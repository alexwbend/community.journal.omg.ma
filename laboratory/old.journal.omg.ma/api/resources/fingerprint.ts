import express from 'express';
import database from '~/database';

const router = express.Router();

type SortOption = "issues" | "symbols";

router.get("/", async (request, response, next) => {
    try {
        const page = Math.max(1, parseInt(request.query.page as string) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(request.query.limit as string) || 20));
        const skip = (page - 1) * limit;
        const sort: SortOption = (request.query.sort as string) === "symbols" ? "symbols" : "issues";

        const orderBy = sort === "symbols" 
            ? { Symbols: { _count: 'desc' as const } }
            : { Issues: { _count: 'desc' as const } };

        const [fingerprints, total] = await Promise.all([
            database.fingerprint.findMany({
                orderBy,
                skip,
                take: limit,
                include: {
                    _count: {
                        select: { Issues: true, Symbols: true }
                    }
                }
            }),
            database.fingerprint.count()
        ]);

        response.json({
            data: fingerprints,
            pagination: {
                page,
                limit,
                total,
                pages: Math.ceil(total / limit),
            },
            sort
        });
    } catch (error) {
        next(error);
    }
})

router.get("/distribution", async (request, response, next) => {
    try {
        const granularity = (request.query.granularity as string) || "year";

        // Get all fingerprints with their earliest issue date
        const fingerprints = await database.fingerprint.findMany({
            select: {
                id: true,
                Issues: {
                    select: { date: true },
                    orderBy: { date: 'asc' },
                    take: 1
                }
            }
        });

        const getKey = (date: Date): string => {
            switch (granularity) {
                case "month":
                    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
                case "decade":
                    return `${Math.floor(date.getFullYear() / 10) * 10}s`;
                case "year":
                default:
                    return `${date.getFullYear()}`;
            }
        };

        // Aggregate by granularity based on first appearance
        const distribution = new Map<string, number>();
        
        for (const fp of fingerprints) {
            if (fp.Issues.length === 0) continue;
            
            const date = new Date(fp.Issues[0].date);
            const key = getKey(date);
            distribution.set(key, (distribution.get(key) || 0) + 1);
        }

        const totalFingerprints = fingerprints.filter(fp => fp.Issues.length > 0).length;

        // Convert to sorted array with percentage
        const data = Array.from(distribution.entries())
            .map(([period, count]) => ({
                period,
                count,
                percentage: Math.round((count / totalFingerprints) * 10000) / 100
            }))
            .sort((a, b) => a.period.localeCompare(b.period));

        response.json({
            granularity,
            total: totalFingerprints,
            data
        });
    } catch (error) {
        next(error);
    }
})

router.get("/clusters", async (request, response, next) => {
    try {
        console.log("[clusters] Starting request...");
        
        // Get all fingerprints with their symbols and earliest issue date
        console.log("[clusters] Fetching fingerprints...");
        const fingerprints = await database.fingerprint.findMany({
            select: {
                id: true,
                value: true,
                Symbols: {
                    select: { id: true, value: true }
                },
                Issues: {
                    select: { date: true },
                    orderBy: { date: 'asc' },
                    take: 1
                },
                _count: {
                    select: { Issues: true, Symbols: true }
                }
            }
        });
        console.log(`[clusters] Fetched ${fingerprints.length} fingerprints`);

        // Calculate decade for each fingerprint based on earliest issue date
        const getDecade = (date: Date): string => {
            const year = date.getFullYear();
            const decadeStart = Math.floor(year / 10) * 10;
            return `${decadeStart}s`;
        };

        // Build nodes
        console.log("[clusters] Building nodes...");
        const nodes = fingerprints.map(fp => {
            const earliestDate = fp.Issues.length > 0 
                ? new Date(fp.Issues[0].date) 
                : new Date();
            
            return {
                id: fp.id,
                issueCount: fp._count.Issues,
                symbolCount: fp._count.Symbols,
                decade: getDecade(earliestDate),
                earliestDate: earliestDate.toISOString().split('T')[0]
            };
        });
        console.log(`[clusters] Built ${nodes.length} nodes`);

        // Collect all decades
        const decadesSet = new Set(nodes.map(n => n.decade));
        const decades = Array.from(decadesSet).sort();
        console.log(`[clusters] Found ${decades.length} decades`);

        // Build inverted index: symbolValue -> array of fingerprintIds
        console.log("[clusters] Building symbol index...");
        const symbolValueToFingerprints = new Map<string, number[]>();
        
        for (const fp of fingerprints) {
            for (const symbol of fp.Symbols) {
                // Use symbol VALUE as the key (not ID) since same font/size 
                // in different fingerprints have different IDs
                if (!symbolValueToFingerprints.has(symbol.value)) {
                    symbolValueToFingerprints.set(symbol.value, []);
                }
                symbolValueToFingerprints.get(symbol.value)!.push(fp.id);
            }
        }
        console.log(`[clusters] Indexed ${symbolValueToFingerprints.size} unique symbol values`);

        // Build edges using inverted index - group by symbol VALUE
        console.log("[clusters] Building edges...");
        const edgeMap = new Map<string, { source: number; target: number; sharedSymbols: string[] }>();
        
        for (const [symbolValue, fingerprintIds] of symbolValueToFingerprints) {
            if (fingerprintIds.length < 2) continue;
            
            // Generate all pairs of fingerprints that share this symbol value
            for (let i = 0; i < fingerprintIds.length; i++) {
                for (let j = i + 1; j < fingerprintIds.length; j++) {
                    const fp1 = fingerprintIds[i];
                    const fp2 = fingerprintIds[j];
                    const edgeKey = fp1 < fp2 ? `${fp1}-${fp2}` : `${fp2}-${fp1}`;
                    
                    if (!edgeMap.has(edgeKey)) {
                        edgeMap.set(edgeKey, {
                            source: Math.min(fp1, fp2),
                            target: Math.max(fp1, fp2),
                            sharedSymbols: []
                        });
                    }
                    
                    edgeMap.get(edgeKey)!.sharedSymbols.push(symbolValue);
                }
            }
        }
        console.log(`[clusters] Built ${edgeMap.size} raw edges`);

        // Convert edges to final format, filtering for ≥2 shared symbols
        const edges = [];
        for (const [edgeKey, edgeData] of edgeMap) {
            if (edgeData.sharedSymbols.length >= 2) {
                edges.push({
                    source: edgeData.source,
                    target: edgeData.target,
                    sharedCount: edgeData.sharedSymbols.length,
                    sharedSymbols: edgeData.sharedSymbols
                });
            }
        }
        console.log(`[clusters] Returning ${edges.length} edges with >=2 shared symbols`);

        response.json({
            nodes,
            edges,
            decades
        });
        console.log("[clusters] Request completed successfully");
    } catch (error) {
        console.error("[clusters] Error:", error);
        next(error);
    }
})

router.get("/:id", async (request, response, next) => {
    try {
        const fingerprint = await database.fingerprint.findUnique({
            where: { id: parseInt(request.params.id) },
        });

        if (!fingerprint) {
            return response.status(404).json({ message: "fingerprint not found" });
        }

        response.json(fingerprint);
    } catch (error) {
        next(error);
    }
})

router.get("/:id/distribution", async (request, response, next) => {
    try {
        const fingerprintId = parseInt(request.params.id);
        const granularity = (request.query.granularity as string) || "year";

        const fingerprint = await database.fingerprint.findUnique({
            where: { id: fingerprintId },
            select: { id: true }
        });

        if (!fingerprint) {
            return response.status(404).json({ message: "fingerprint not found" });
        }

        // Get fingerprint issues and all issues in parallel
        const [fingerprintIssues, allIssues] = await Promise.all([
            database.issue.findMany({
                where: { fingerprint: fingerprintId },
                select: { date: true },
                orderBy: { date: 'asc' }
            }),
            database.issue.findMany({
                select: { date: true },
                orderBy: { date: 'asc' }
            })
        ]);

        const getKey = (date: Date): string => {
            switch (granularity) {
                case "month":
                    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
                case "decade":
                    return `${Math.floor(date.getFullYear() / 10) * 10}s`;
                case "year":
                default:
                    return `${date.getFullYear()}`;
            }
        };

        // Aggregate fingerprint issues by granularity
        const fpDistribution = new Map<string, number>();
        for (const issue of fingerprintIssues) {
            const key = getKey(new Date(issue.date));
            fpDistribution.set(key, (fpDistribution.get(key) || 0) + 1);
        }

        // Aggregate all issues by granularity
        const totalDistribution = new Map<string, number>();
        for (const issue of allIssues) {
            const key = getKey(new Date(issue.date));
            totalDistribution.set(key, (totalDistribution.get(key) || 0) + 1);
        }

        // Convert to sorted array with count and total
        const data = Array.from(fpDistribution.entries())
            .map(([period, count]) => ({
                period,
                count,
                total: totalDistribution.get(period) || 0,
                percentage: Math.round((count / (totalDistribution.get(period) || 1)) * 10000) / 100
            }))
            .sort((a, b) => a.period.localeCompare(b.period));

        response.json({
            fingerprint: fingerprintId,
            granularity,
            total: fingerprintIssues.length,
            data
        });
    } catch (error) {
        next(error);
    }
})

import symbols from './fingerprint.symbols';
import issues from './fingerprint.issues';

router.use("/:id/symbols", symbols);
router.use("/:id/issues", issues);

export default router;

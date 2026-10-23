import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Card, Slider, Tag } from "antd";
import { Loader } from "../../components/Loader";
import * as d3 from "d3";

interface ClusterNode {
  id: number;
  issueCount: number;
  symbolCount: number;
  decade: string;
  earliestDate: string;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

interface ClusterEdge {
  source: number | ClusterNode;
  target: number | ClusterNode;
  sharedCount: number;
  sharedSymbols: string[];
}

interface ClusterData {
  nodes: ClusterNode[];
  edges: ClusterEdge[];
  decades: string[];
}

// Stable color scale that doesn't change on every render
const getDecadeColor = (decade: string, decades: string[]): string => {
  const colorScale = d3.scaleOrdinal<string, string>(decades, d3.schemeCategory10);
  return colorScale(decade);
};

function Graph({ data, minSharedThreshold }: { data: ClusterData; minSharedThreshold: number }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const containerRef = useRef<d3.Selection<SVGGElement, unknown, null, undefined> | null>(null);
  const nodesRef = useRef<ClusterNode[]>([]);
  const [hoveredNode, setHoveredNode] = useState<ClusterNode | null>(null);
  const [hoveredEdge, setHoveredEdge] = useState<ClusterEdge | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });

  // Initialize simulation once
  useEffect(() => {
    if (!svgRef.current || !data) return;

    const svg = d3.select(svgRef.current);
    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;

    // Create container
    const container = svg.append("g");
    containerRef.current = container;

    // Add zoom behavior
    const zoom = d3.zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.1, 4])
      .on("zoom", (event) => {
        container.attr("transform", event.transform);
      });
    svg.call(zoom as any);

    // Create groups
    container.append("g").attr("class", "links");
    container.append("g").attr("class", "nodes");
    container.append("g").attr("class", "labels");

    return () => {
      svg.selectAll("*").remove();
    };
  }, []); // Only run once on mount

  // Setup simulation and nodes when data changes
  useEffect(() => {
    if (!svgRef.current || !data || !containerRef.current) return;

    const svg = d3.select(svgRef.current);
    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;
    const container = containerRef.current;

    // Initialize nodes with random positions near center
    nodesRef.current = data.nodes.map(n => ({
      ...n,
      x: n.x ?? width / 2 + (Math.random() - 0.5) * 200,
      y: n.y ?? height / 2 + (Math.random() - 0.5) * 200,
    }));

    // Create nodes FIRST (before simulation)
    const nodeGroup = container.select("g.nodes");
    const nodes = nodeGroup
      .selectAll<SVGCircleElement, ClusterNode>("circle")
      .data(nodesRef.current, (d: any) => d.id);

    nodes.exit().remove();

    const nodesEnter = nodes.enter()
      .append("circle")
      .attr("cx", (d: any) => d.x)
      .attr("cy", (d: any) => d.y)
      .attr("r", (d: any) => Math.sqrt(d.issueCount) * 3 + 5)
      .attr("fill", (d: any) => getDecadeColor(d.decade, data.decades))
      .attr("stroke", "#fff")
      .attr("stroke-width", 2)
      .style("cursor", "pointer");

    // Create labels
    const labelGroup = container.select("g.labels");
    const labels = labelGroup
      .selectAll<SVGTextElement, ClusterNode>("text")
      .data(nodesRef.current.filter(d => d.issueCount > 20), (d: any) => d.id);

    labels.exit().remove();

    labels.enter()
      .append("text")
      .attr("x", (d: any) => d.x)
      .attr("y", (d: any) => d.y)
      .text((d: any) => `#${d.id}`)
      .attr("font-size", "10px")
      .attr("fill", "#374151")
      .attr("text-anchor", "middle")
      .attr("dy", ".35em")
      .attr("pointer-events", "none")
      .style("user-select", "none");

    // Create a map of node IDs to node objects
    const nodeMap = new Map(nodesRef.current.map(n => [n.id, n]));

    // Use edges with >=2 shared symbols for clustering
    const clusterEdges = data.edges
      .filter(e => e.sharedCount >= 2)
      .sort((a, b) => b.sharedCount - a.sharedCount)
      .slice(0, 3000)
      .map(e => ({
        ...e,
        source: nodeMap.get(e.source as number) || e.source,
        target: nodeMap.get(e.target as number) || e.target
      }));

    console.log(`[clusters] Using ${clusterEdges.length} edges for clustering`);

    // Add drag behavior to nodes
    nodes.merge(nodesEnter as any)
      .call(d3.drag<SVGCircleElement, ClusterNode>()
        .on("drag", (event, d) => {
          d.x = event.x;
          d.y = event.y;
          d3.select(event.target)
            .attr("cx", d.x)
            .attr("cy", d.y);
          
          // Update connected edges
          container.select("g.links").selectAll<SVGLineElement, ClusterEdge>("line")
            .filter((l: any) => (l.source as ClusterNode).id === d.id || (l.target as ClusterNode).id === d.id)
            .attr("x1", (l: any) => (l.source as ClusterNode).x ?? 0)
            .attr("y1", (l: any) => (l.source as ClusterNode).y ?? 0)
            .attr("x2", (l: any) => (l.target as ClusterNode).x ?? 0)
            .attr("y2", (l: any) => (l.target as ClusterNode).y ?? 0);
          
          // Update label
          container.select("g.labels").selectAll<SVGTextElement, ClusterNode>("text")
            .filter((t: any) => t.id === d.id)
            .attr("x", d.x)
            .attr("y", d.y);
        })
      )
      .on("mouseenter", function(event, d) {
        d3.select(this)
          .attr("stroke", "#3b82f6")
          .attr("stroke-width", 3)
          .attr("r", Math.sqrt(d.issueCount) * 3 + 8);
        setHoveredNode(d);
        setMousePos({ x: event.pageX, y: event.pageY });
      })
      .on("mouseleave", function(event, d) {
        d3.select(this)
          .attr("stroke", "#fff")
          .attr("stroke-width", 2)
          .attr("r", Math.sqrt(d.issueCount) * 3 + 5);
        setHoveredNode(null);
      })
      .on("click", (event, d) => {
        event.stopPropagation();
        window.open(`/fingerprint/${d.id}`, '_blank');
      });

    // Run force simulation AFTER nodes are created
    const simulation = d3.forceSimulation(nodesRef.current)
      .force("link", d3.forceLink(clusterEdges)
        .id((d: any) => d.id)
        .distance(50)
        .strength(1)
      )
      .force("charge", d3.forceManyBody().strength(-600))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collision", d3.forceCollide().radius((d: any) => Math.sqrt(d.issueCount) * 3 + 8))
      .alphaDecay(0.01)
      .on("end", () => {
        console.log("[clusters] Simulation ended - layout stabilized");
      });

    // Setup tick function to update positions during simulation
    simulation.on("tick", () => {
      nodeGroup.selectAll<SVGCircleElement, ClusterNode>("circle")
        .attr("cx", (d: any) => d.x ?? 0)
        .attr("cy", (d: any) => d.y ?? 0);

      labelGroup.selectAll<SVGTextElement, ClusterNode>("text")
        .attr("x", (d: any) => d.x ?? 0)
        .attr("y", (d: any) => d.y ?? 0);
    });

    // Let simulation run for 6 seconds
    setTimeout(() => {
      simulation.stop();
      console.log("[clusters] Simulation stopped after 6 seconds");
    }, 6000);

    return () => {
      simulation.stop();
    };
  }, [data]);

  // Update edge visibility when threshold changes
  useEffect(() => {
    if (!containerRef.current || !data) return;

    const container = containerRef.current;

    // Create a map of node IDs to node objects for edge references
    const nodeMap = new Map(nodesRef.current.map(n => [n.id, n]));

    // Filter edges by threshold and convert source/target to node references
    const visibleEdges = data.edges
      .filter(e => e.sharedCount >= minSharedThreshold)
      .map(e => ({
        ...e,
        source: nodeMap.get(e.source as number) || e.source,
        target: nodeMap.get(e.target as number) || e.target
      }));

    // Update links
    const linkGroup = container.select("g.links");
    
    // Remove existing links
    linkGroup.selectAll("line").remove();
    
    // Add new links with current positions
    linkGroup
      .selectAll<SVGLineElement, ClusterEdge>("line")
      .data(visibleEdges)
      .enter()
      .append("line")
      .attr("x1", (d: any) => (d.source as ClusterNode).x ?? 0)
      .attr("y1", (d: any) => (d.source as ClusterNode).y ?? 0)
      .attr("x2", (d: any) => (d.target as ClusterNode).x ?? 0)
      .attr("y2", (d: any) => (d.target as ClusterNode).y ?? 0)
      .attr("stroke", "#94a3b8")
      .attr("stroke-opacity", 0.6)
      .attr("stroke-width", (d: any) => Math.sqrt(d.sharedCount) * 2)
      .style("cursor", "pointer")
      .on("mouseenter", function(event, d) {
        d3.select(this).attr("stroke", "#3b82f6").attr("stroke-opacity", 1);
        setHoveredEdge(d);
        setMousePos({ x: event.pageX, y: event.pageY });
      })
      .on("mouseleave", function() {
        d3.select(this).attr("stroke", "#94a3b8").attr("stroke-opacity", 0.6);
        setHoveredEdge(null);
      });
  }, [minSharedThreshold, data]);

  return (
    <div className="relative w-full h-full">
      <svg
        ref={svgRef}
        className="w-full h-full bg-white dark:bg-gray-900 rounded-lg"
        style={{ minHeight: "600px" }}
      />
      
      {/* Node tooltip */}
      {hoveredNode && (
        <div
          className="fixed z-50 p-3 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 pointer-events-none"
          style={{
            left: mousePos.x + 15,
            top: mousePos.y + 15,
          }}
        >
          <div className="flex items-center gap-2 mb-2">
            <span
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: getDecadeColor(hoveredNode.decade, data.decades) }}
            />
            <span className="font-semibold text-gray-800 dark:text-gray-200">
              Fingerprint #{hoveredNode.id}
            </span>
          </div>
          <div className="text-sm text-gray-600 dark:text-gray-400 space-y-1">
            <div>Decade: <span className="font-medium">{hoveredNode.decade}</span></div>
            <div>Issues: <span className="font-medium">{hoveredNode.issueCount}</span></div>
            <div>Symbols: <span className="font-medium">{hoveredNode.symbolCount}</span></div>
            <div className="text-xs text-gray-500">
              First seen: {hoveredNode.earliestDate}
            </div>
          </div>
          <div className="mt-2 text-xs text-blue-600">Click to view details</div>
        </div>
      )}

      {/* Edge tooltip */}
      {hoveredEdge && (
        <div
          className="fixed z-50 p-3 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 pointer-events-none max-w-xs"
          style={{
            left: mousePos.x + 15,
            top: mousePos.y + 15,
          }}
        >
          <div className="font-semibold text-gray-800 dark:text-gray-200 mb-2">
            Shared Symbols: {hoveredEdge.sharedCount}
          </div>
          <div className="text-xs text-gray-600 dark:text-gray-400">
            Between fingerprints #{(hoveredEdge.source as ClusterNode).id ?? hoveredEdge.source} and #{(hoveredEdge.target as ClusterNode).id ?? hoveredEdge.target}
          </div>
          <div className="mt-2 max-h-32 overflow-y-auto">
            {hoveredEdge.sharedSymbols.slice(0, 5).map((symbol, idx) => (
              <div key={idx} className="text-xs text-gray-500 font-mono truncate">
                {symbol}
              </div>
            ))}
            {hoveredEdge.sharedSymbols.length > 5 && (
              <div className="text-xs text-gray-400 italic">
                +{hoveredEdge.sharedSymbols.length - 5} more...
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Legend({ decades }: { decades: string[] }) {
  return (
    <div className="flex flex-wrap gap-4 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg">
      {decades.map(decade => (
        <div key={decade} className="flex items-center gap-2">
          <span
            className="w-4 h-4 rounded-full"
            style={{ backgroundColor: getDecadeColor(decade, decades) }}
          />
          <span className="text-sm text-gray-700 dark:text-gray-300">{decade}</span>
        </div>
      ))}
    </div>
  );
}

export default function Clusters() {
  const [minSharedThreshold, setMinSharedThreshold] = useState(1);
  
  const query = useQuery({
    queryKey: ["fingerprint", "clusters"],
    queryFn: async () => {
      const url = new URL("/fingerprint/clusters", "http://localhost:1337");
      const response = await fetch(url);
      
      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }
      
      const data = await response.json();
      
      // Validate response structure
      if (!data.nodes || !data.edges || !data.decades) {
        console.error("Invalid API response:", data);
        throw new Error("Invalid response structure from API");
      }
      
      return data as ClusterData;
    },
  });

  if (query.isLoading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-200px)]">
        <Loader />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="p-4 text-red-500">
        Error loading clusters: {query.error?.message}
      </div>
    );
  }

  const data = query.data;
  
  // Validate data structure
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges) || !Array.isArray(data.decades)) {
    console.error("Invalid data structure:", data);
    return (
      <div className="p-4 text-red-500">
        Error: Invalid data structure received from server. 
        <pre className="mt-2 text-xs bg-gray-100 p-2 rounded overflow-auto max-h-40">
          {JSON.stringify(data, null, 2)}
        </pre>
      </div>
    );
  }

  const filteredEdges = data.edges.filter(e => e.sharedCount >= minSharedThreshold);

  return (
    <div className="flex flex-col h-full gap-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <h1 className="text-3xl font-semibold">Fingerprint Clusters</h1>
          <Tag color="blue">{data.nodes.length} fingerprints</Tag>
          <Tag color="green">{filteredEdges.length} connections</Tag>
        </div>
        <Link
          to="/fingerprints"
          className="text-blue-600 hover:underline text-sm"
        >
          ← Back to list
        </Link>
      </div>

      {/* Legend */}
      <Legend decades={data.decades} />

      {/* Controls */}
      <Card size="small" className="w-full">
        <div className="flex items-center gap-4">
          <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">
            Minimum shared symbols:
          </span>
          <Slider
            min={1}
            max={20}
            step={1}
            value={minSharedThreshold}
            onChange={setMinSharedThreshold}
            className="flex-1 max-w-xs"
          />
          <span className="text-sm font-medium text-gray-800 dark:text-gray-200 min-w-[2rem]">
            {minSharedThreshold}
          </span>
          <span className="text-xs text-gray-500">
            Showing edges with ≥{minSharedThreshold} shared symbols
          </span>
        </div>
      </Card>

      {/* Graph */}
      <div className="flex-1 min-h-[600px] border border-gray-200 dark:border-gray-700 rounded-lg overflow-hidden">
        <Graph data={data} minSharedThreshold={minSharedThreshold} />
      </div>

      {/* Instructions */}
      <div className="flex items-center justify-center gap-6 text-xs text-gray-500">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-gray-400"></span>
          Node size = Issue count
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-8 h-0.5 bg-gray-400"></span>
          Line thickness = Shared symbols
        </span>
        <span>Click node to view fingerprint</span>
        <span>Drag to reposition</span>
        <span>Scroll to zoom</span>
      </div>
    </div>
  );
}

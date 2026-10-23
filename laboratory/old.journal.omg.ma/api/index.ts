import express from 'express';
import cors from 'cors';
import ingestor from './ingestor';
import database from './database';

const api = express();

api.use(cors());
api.use(express.json());

api.get('/stats', async (request, response, next) => {
    try {
        const [issues, artifacts, fingerprints] = await Promise.all([
            database.issue.count(),
            database.artifact.count(),
            database.fingerprint.count()
        ]);

        response.json({
            issues,
            artifacts,
            fingerprints
        });
    } catch (error) {
        next(error);
    }
});

import issue from './resources/issue';
import fingerprint from './resources/fingerprint';
import artifact from './resources/artifact';
import symbol from './resources/symbol';

api.use('/issue', issue);
api.use('/fingerprint', fingerprint);
api.use('/artifact', artifact);
api.use('/symbol', symbol);

import error from './error';

api.use(error)

api.listen(process.env.PORT, () => {
  console.log(`api.journal.omg.ma running on http://localhost:${process.env.PORT}`);
  ingestor();
});

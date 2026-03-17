import { getEmbedding } from '../ai/gemini.js';
import { vectorStore } from '../db/vectorStore.js';
import * as dotenv from 'dotenv';
import path from 'path';

dotenv.config();

const sampleIncidents = [
  {
    issue: "Database connection timeout in production for user login service",
    fix: "Increased DB pool size from 10 to 50 and optimized the SQL query for session lookup.",
    link: "https://jira.com/pro-123"
  },
  {
    issue: "Out of memory error in the image processing microservice",
    fix: "Added more heap memory (Xmx) and switched to streamed image processing to avoid loading large files in memory.",
    link: "https://jira.com/pro-456"
  },
  {
    issue: "Slow response times for the checkout page during peak hours",
    fix: "Implemented Redis caching for the product catalog and started using a CDN for static assets.",
    link: "https://jira.com/pro-789"
  },
  {
    issue: "Frontend application crashing on IE11 due to unsupported Javascript syntax",
    fix: "Updated Babel configuration to include IE11 polyfills and transpile modern JS features.",
    link: "https://jira.com/pro-000"
  }
];

async function ingestSamples() {
  console.log("Starting ingestion...");
  await vectorStore.init();
  
  for (const sample of sampleIncidents) {
    console.log(`Ingesting sample: "${sample.issue.substring(0, 30)}..."`);
    const embedding = await getEmbedding(sample.issue);
    await vectorStore.save({
      ...sample,
      embedding
    });
  }
  
  console.log("Ingestion complete!");
}

ingestSamples().catch(console.error);

import { Pool } from 'pg';
import { registerType } from 'pgvector/pg';
import * as dotenv from 'dotenv';
import crypto from 'crypto';

dotenv.config();

export interface Incident {
  id?: string;
  issue: string;
  fix: string;
  embedding: number[];
  link?: string;
  metadata?: Record<string, any>;
}

export class VectorStore {
  private pool: Pool;

  constructor() {
    this.pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });
  }

  // Ensure the database table and vector extension exist
  async init() {
    console.log("Connecting to PostgreSQL...");
    
    // Register pgvector array type parsing
    const client = await this.pool.connect();
    try {
      await registerType(client);

      // 1. Enable pgvector extension
      await client.query(`CREATE EXTENSION IF NOT EXISTS vector`);
      
      // 2. Create the incidents table if it doesn't exist
      // gemini-embedding-001 or text-embedding-004 output 3072 dimensions
      await client.query(`
        CREATE TABLE IF NOT EXISTS incidents (
          id VARCHAR(100) PRIMARY KEY,
          issue TEXT NOT NULL,
          fix TEXT NOT NULL,
          link TEXT,
          metadata JSONB,
          embedding vector(3072)
        )
      `);
      
      console.log(`PostgreSQL connected and 'incidents' table verified.`);
    } finally {
      client.release();
    }
  }

  async save(incident: Incident) {
    const id = incident.id || crypto.createHash('md5').update(incident.issue).digest('hex');
    
    const query = `
      INSERT INTO incidents (id, issue, fix, link, metadata, embedding)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (id) DO UPDATE SET 
        issue = EXCLUDED.issue,
        fix = EXCLUDED.fix,
        link = EXCLUDED.link,
        metadata = EXCLUDED.metadata,
        embedding = EXCLUDED.embedding
    `;

    const values = [
      id,
      incident.issue,
      incident.fix,
      incident.link || null,
      incident.metadata ? JSON.stringify(incident.metadata) : null,
      `[${incident.embedding.join(',')}]` // Format for pgvector
    ];

    await this.pool.query(query, values);
    
    console.log(`Saved incident to PostgreSQL: ${id}`);
    return { ...incident, id };
  }

  // Find Top K most similar incidents using Cosine Distance (<=>)
  async search(queryVector: number[], topK: number = 3): Promise<Incident[]> {
    const query = `
      SELECT id, issue, fix, link, metadata, embedding
      FROM incidents
      ORDER BY embedding <=> $1
      LIMIT $2
    `;
    
    const vectorString = `[${queryVector.join(',')}]`;
    const result = await this.pool.query(query, [vectorString, topK]);

    return result.rows.map(row => ({
      id: row.id,
      issue: row.issue,
      fix: row.fix,
      link: row.link,
      metadata: row.metadata,
      // pgvector returns a Float32Array or string, ensure it's a number[]
      embedding: Array.from(row.embedding) as number[] 
    }));
  }
}

export const vectorStore = new VectorStore();

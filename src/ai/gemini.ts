import { GoogleGenerativeAI } from "@google/generative-ai";
import * as dotenv from "dotenv";

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY as string);

// Generate an embedding for a piece of text
export async function getEmbedding(text: string): Promise<number[]> {
  const model = genAI.getGenerativeModel({ model: "gemini-embedding-001" });
  const result = await model.embedContent(text);
  return result.embedding.values;
}

// Generate a summary/answer using the retrieved context
export async function generateAnswer(query: string, context: string): Promise<string> {
  const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
  
  const prompt = `
    You are a production support AI bot. 
    A user has reported this issue: "${query}"
    
    Here are some related past production issues and their fixes:
    ${context}
    
    Based on the above, please suggest the most likely cause and fix for the new issue. 
    Be concise and professional.
  `;

  const result = await model.generateContent(prompt);
  return result.response.text();
}

// Generate a reply inside a thread, maintaining the context of the conversation
export async function generateThreadReply(threadContext: string, userQuery: string): Promise<string> {
  const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
  
  const prompt = `
    You are a helpful production support AI bot.
    You are currently in a Slack thread helping a user troubleshoot a production incident.
    
    Here is the conversation history in this thread so far:
    ${threadContext}
    
    The user just said: "${userQuery}"
    
    Please respond to the user's latest message, continuing the troubleshooting process. 
    Be concise, helpful, and professional.
  `;

  const result = await model.generateContent(prompt);
  return result.response.text();
}

// Ensure you export the interface
export interface IssueSummary {
  issue: string;
  fix: string;
}

// Generates a clean issue and fix summary from a raw conversation thread
export async function summarizeResolution(threadMessages: string[]): Promise<IssueSummary | null> {
  const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
  
  const conversation = threadMessages.join('\n\n');
  const prompt = `
    You are an AI that summarizes technical production issues from Slack threads.
    Below is a conversation thread about a production incident. 
    Analyze the thread and output a JSON object with exactly two keys: "issue" and "fix".
    
    - "issue": A concise, 1-2 sentence description of the core problem.
    - "fix": A concise description of how it was resolved or the conclusion.
    
    If the thread does not contain a clear issue or resolution, output {"issue": "", "fix": ""}
    
    Here is the conversation:
    ${conversation}
  `;

  try {
    const result = await model.generateContent({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
      }
    });
    
    const text = result.response.text();
    return JSON.parse(text) as IssueSummary;
  } catch (error) {
    console.error("Failed to summarize resolution:", error);
    return null;
  }
}


import { GoogleGenerativeAI } from "@google/generative-ai";
import * as dotenv from "dotenv";

dotenv.config();

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY as string);

async function run() {
  try {
    // There is no high-level listModels in GoogleGenerativeAI class in the standard SDK.
    // However, we can try to use the 'gemini-1.5-flash' model with v1 instead of v1beta.
    // The SDK uses v1beta by default for some methods.
    
    const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" }, { apiVersion: 'v1' });
    const result = await model.generateContent("Hello");
    console.log("Response with v1:", (await result.response).text());
  } catch (error) {
    console.error("v1 failed:", error);
  }
}

run();

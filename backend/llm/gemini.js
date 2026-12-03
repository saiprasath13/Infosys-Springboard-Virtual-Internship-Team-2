"use strict";
/** Thin Gemini adapter exposing the one method the reasoning engine needs. */

function parseJSON(text) {
  if (!text) throw new Error("empty LLM response");
  const cleaned = String(text).replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("LLM response was not valid JSON");
  }
}

class GeminiClient {
  constructor({ apiKey, model }) {
    const { GoogleGenAI } = require("@google/genai");
    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
  }

  async generateJSON({ system, prompt }) {
    const result = await this.ai.models.generateContent({
      model: this.model,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: { systemInstruction: system, responseMimeType: "application/json", temperature: 0.7 },
    });
    return parseJSON(result.text);
  }
}

module.exports = { GeminiClient, parseJSON };

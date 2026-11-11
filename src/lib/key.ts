import { readFileSync } from "node:fs";

const FILE = "blockworks-api-key.txt";

export function blockworksKey(): string {
  const fromEnv = (process.env.BLOCKWORKS_API_KEY ?? "").trim();
  if (fromEnv !== "") return fromEnv;
  try {
    return keyFromText(readFileSync(FILE, "utf8"));
  } catch {
    return "";
  }
}

export function keyFromText(text: string): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  for (const line of lines) {
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const name = line.slice(0, eq).trim();
    if (name !== "BLOCKWORKS_API_KEY") continue;
    return stripQuotes(line.slice(eq + 1).trim());
  }
  if (lines.length === 1 && !lines[0].includes("=") && !lines[0].includes(" ")) return lines[0];
  return "";
}

function stripQuotes(value: string): string {
  if (value.length >= 2 && (value.startsWith('"') || value.startsWith("'")) && value.at(-1) === value[0]) {
    return value.slice(1, -1).trim();
  }
  return value;
}

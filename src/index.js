#!/usr/bin/env node

/**
 * daily-topics
 * -------------
 * Run this at the end of your working day, inside any git repo.
 * It looks at everything you changed today (commits + any uncommitted
 * work-in-progress), sends the diff to Claude, and gets back a clean
 * list of every technical topic, library, pattern, or concept touched
 * that day — so YOU can decide what you actually understand vs. what
 * you leaned on AI/autocomplete for.
 *
 * Nothing is sent anywhere except the Anthropic API. Output is saved
 * locally only (default: ~/daily-topics-log/). No team visibility,
 * no email, no automation — you run it manually, on demand.
 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";

const MAX_DIFF_CHARS = 60000; // keep prompt cost/size sane on big days

/**
 * Parses a --since=<value> CLI flag into a git-compatible "since" string
 * and a human-readable label. Supports:
 *   --since=today       (default)
 *   --since=yesterday
 *   --since=2d           (2 days ago, i.e. that calendar day only)
 *   --since=2026-08-18   (specific date, that calendar day only)
 */
function parseSinceArg() {
  const arg = process.argv.find((a) => a.startsWith("--since="));
  const value = arg ? arg.split("=")[1] : "today";

  const dayMs = 24 * 60 * 60 * 1000;
  let targetDate;

  if (value === "today") {
    targetDate = new Date();
  } else if (value === "yesterday") {
    targetDate = new Date(Date.now() - dayMs);
  } else if (/^\d+d$/.test(value)) {
    const n = parseInt(value, 10);
    targetDate = new Date(Date.now() - n * dayMs);
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    targetDate = new Date(`${value}T00:00:00`);
  } else {
    console.error(
      `✗ Unrecognized --since value: "${value}". Use today, yesterday, Nd, or YYYY-MM-DD.`,
    );
    process.exit(1);
  }

  const dateStr = targetDate.toISOString().slice(0, 10);
  const isToday = dateStr === new Date().toISOString().slice(0, 10);

  return {
    dateStr,
    isToday,
    // git's --since/--until accept human date strings directly
    since: `${dateStr} 00:00:00`,
    until: `${dateStr} 23:59:59`,
  };
}

function run(cmd) {
  try {
    return execSync(cmd, { encoding: "utf-8", maxBuffer: 1024 * 1024 * 50 });
  } catch (err) {
    return "";
  }
}

function getRepoRoot() {
  const root = run("git rev-parse --show-toplevel").trim();
  if (!root) {
    console.error(
      "✗ Not inside a git repository. cd into a repo and try again.",
    );
    process.exit(1);
  }
  return root;
}

function getTodaysAuthorEmail() {
  return run("git config user.email").trim();
}

function getCommitDiffsForRange(authorEmail, since, until) {
  // All commits authored by you within the given date range, on the current branch
  const log = run(
    `git log --since="${since}" --until="${until}" --author="${authorEmail}" --pretty=format:%H`,
  ).trim();

  if (!log) return "";

  const hashes = log.split("\n").filter(Boolean);
  let combined = "";
  for (const hash of hashes) {
    combined += `\n\n### Commit ${hash}\n`;
    combined += run(`git show ${hash} --stat`);
    combined += "\n";
    combined += run(`git show ${hash} -p`);
  }
  return combined;
}

function getUncommittedDiff() {
  // Staged + unstaged changes not yet committed — very common by "end of day"
  const staged = run("git diff --cached");
  const unstaged = run("git diff");
  let combined = "";
  if (staged.trim())
    combined += `\n\n### Staged (uncommitted) changes\n${staged}`;
  if (unstaged.trim())
    combined += `\n\n### Unstaged (uncommitted) changes\n${unstaged}`;
  return combined;
}

function truncate(text, max) {
  if (text.length <= max) return text;
  const half = Math.floor(max / 2);
  return (
    text.slice(0, half) +
    `\n\n... [truncated ${text.length - max} chars] ...\n\n` +
    text.slice(text.length - half)
  );
}

async function extractTopics(diffText, repoName) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    console.error("✗ ANTHROPIC_API_KEY is not set. See README for setup.");
    process.exit(1);
  }

  const client = new Anthropic({ apiKey });

  const prompt = `You are helping a senior full-stack engineer reflect on their own learning.
Below is a git diff of everything they changed today in the "${repoName}" repo, some of it
written with AI assistance (Cursor). Do NOT judge or rate their skill. Do NOT guess what
they do/don't understand. Just extract and list, factually, every distinct technical
topic, technology, library, framework, language feature, design pattern, algorithm, or
concept that appears in this diff.

Group them under short category headers (e.g. "Frontend", "Backend/API", "Database",
"DevOps/Infra", "Testing", "Language features", "Patterns/Architecture", "Other").
Within each category, list topics as short bullet points (a few words each, not full
sentences). Skip a category entirely if nothing relevant appears. Keep it factual and
terse — this is a checklist for self-review, not an essay.

Diff:
${diffText}`;

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 1500,
    messages: [{ role: "user", content: prompt }],
  });

  return response.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n")
    .trim();
}

function getLogDir() {
  const custom = process.env.DAILY_TOPICS_LOG_DIR;
  const dir = custom || path.join(os.homedir(), "daily-topics-log");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function saveLog(dir, repoName, dateStr, content) {
  const fileName = `${dateStr}.md`;
  const filePath = path.join(dir, fileName);
  const header = `\n\n---\n\n## ${repoName} — ${dateStr}\n\n`;
  fs.appendFileSync(filePath, header + content + "\n");
  return filePath;
}

async function main() {
  const repoRoot = getRepoRoot();
  const repoName = path.basename(repoRoot);
  process.chdir(repoRoot);

  const authorEmail = getTodaysAuthorEmail();
  if (!authorEmail) {
    console.error("✗ No git user.email configured for this repo.");
    process.exit(1);
  }

  const { dateStr, isToday, since, until } = parseSinceArg();
  const label = isToday ? "today" : dateStr;

  console.log(`Gathering changes in "${repoName}" for ${label}...`);

  let diff = "";
  diff += getCommitDiffsForRange(authorEmail, since, until);
  if (isToday) {
    // Uncommitted changes only make sense for "right now" (today), not past days
    diff += getUncommittedDiff();
  }

  if (!diff.trim()) {
    console.log(
      `No changes found for ${label} in this repo. Nothing to analyze.`,
    );
    console.log(
      `Tip: try a different day, e.g. --since=yesterday or --since=2026-08-15`,
    );
    return;
  }

  diff = truncate(diff, MAX_DIFF_CHARS);

  console.log(
    "Sending to Claude for topic extraction (this repo only, local run)...",
  );
  const topics = await extractTopics(diff, repoName);

  console.log("\n" + "=".repeat(60));
  console.log(`Topics touched ${label} — ${repoName}`);
  console.log("=".repeat(60) + "\n");
  console.log(topics);

  const dir = getLogDir();
  const filePath = saveLog(dir, repoName, dateStr, topics);

  console.log(`\nSaved to: ${filePath}`);
}

main().catch((err) => {
  console.error("✗ Error:", err.message);
  process.exit(1);
});

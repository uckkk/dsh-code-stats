// dsh-code-stats — 代码统计（DeepSeek Harness）。
// 扫描项目，按语言统计文件数与代码行数，返回语言分布与最大文件清单。纯 Node，无网络。
import { defineTool } from "@deepseek-ai/dsh-tools";
import { readFile, readdir } from "node:fs/promises";
import { join, relative } from "node:path";

const name = "代码统计";
const inject = ["tools"];

const MAX_FILES = 20000;

const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", ".hg", "dist", "build", "out", ".next", ".nuxt", "coverage", "__pycache__", ".venv", "venv", ".cache", ".idea", ".vscode", "Pods", "vendor"]);
const SKIP_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".woff", ".woff2", ".ttf", ".eot", ".pdf", ".zip", ".gz", ".tgz", ".tar", ".7z", ".rar", ".mp3", ".mp4", ".mov", ".avi", ".db", ".sqlite", ".bin", ".exe", ".dll", ".so", ".dylib", ".a", ".o", ".class", ".jar", ".war", ".pyc", ".wasm", ".lock", ".map", ".min.js", ".min.css"]);

const LANG = [
  [/\.(tsx)$/, "TSX"],
  [/\.(jsx)$/, "JSX"],
  [/\.(m?ts)$/, "TypeScript"],
  [/\.(m?js|cjs)$/, "JavaScript"],
  [/\.py$/, "Python"],
  [/\.go$/, "Go"],
  [/\.rs$/, "Rust"],
  [/\.java$/, "Java"],
  [/\.rb$/, "Ruby"],
  [/\.php$/, "PHP"],
  [/\.(c|h)$/, "C/C++"],
  [/\.(cpp|cc|hpp|cxx)$/, "C++"],
  [/\.cs$/, "C#"],
  [/\.swift$/, "Swift"],
  [/\.kt$/, "Kotlin"],
  [/\.scala$/, "Scala"],
  [/\.vue$/, "Vue"],
  [/\.svelte$/, "Svelte"],
  [/\.json$/, "JSON"],
  [/\.ya?ml$/, "YAML"],
  [/\.(md|markdown)$/, "Markdown"],
  [/\.html?$/, "HTML"],
  [/\.css$/, "CSS"],
  [/\.(scss|less)$/, "SCSS/Less"],
  [/\.(sh|bash)$/, "Shell"],
  [/\.sql$/, "SQL"],
  [/\.tf$/, "Terraform"],
  [/\.(proto)$/, "Protobuf"],
];

function langOf(name) {
  for (const [re, l] of LANG) if (re.test(name)) return l;
  return "其他";
}

function isBinary(buf) {
  const head = buf.subarray(0, 8000);
  for (let i = 0; i < head.length; i++) if (head[i] === 0) return true;
  return false;
}

async function walk(root, out) {
  let entries;
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (out.files.length >= MAX_FILES) return;
    const full = join(root, ent.name);
    if (ent.isDirectory()) { if (SKIP_DIRS.has(ent.name)) continue; await walk(full, out); }
    else if (ent.isFile()) {
      const ext = ent.name.includes(".") ? "." + ent.name.split(".").pop().toLowerCase() : "";
      if (SKIP_EXT.has(ext)) continue;
      out.files.push(full);
    }
  }
}

async function apply(ctx, _config) {
  ctx.tools.register(defineTool({
    name: "code_stats",
    description:
      "扫描项目代码，按语言统计文件数与代码行数，返回语言分布与最大的文件清单（前 20）。用于了解项目规模与技术构成。`root` 传项目根目录，默认当前工作目录。自动跳过 node_modules/.git/二进制/图片/压缩包等。",
    parameters: {
      root: { type: "string", description: "项目根目录。默认当前工作目录。" },
    },
    output: {
      schema: {
        type: "object", additionalProperties: false,
        properties: {
          totalFiles: { type: "integer", required: true },
          totalLines: { type: "integer", required: true },
          languages: {
            type: "array", required: true,
            items: {
              type: "object", additionalProperties: false,
              properties: {
                language: { type: "string", required: true },
                files: { type: "integer", required: true },
                lines: { type: "integer", required: true },
              },
            },
          },
          largestFiles: {
            type: "array", required: true,
            items: {
              type: "object", additionalProperties: false,
              properties: { file: { type: "string", required: true }, lines: { type: "integer", required: true } },
            },
          },
        },
      },
      render: (_args, value) => [{
        type: "text",
        text: `代码统计：${value.totalFiles} 个文件、${value.totalLines} 行。\n语言分布：\n${value.languages.slice(0, 15).map((l) => `  - ${l.language}: ${l.files} 文件 / ${l.lines} 行`).join("\n")}`,
      }],
    },
    execute: async (args) => {
      const root = args.root || process.cwd();
      const out = { files: [] };
      await walk(root, out);
      const byLang = new Map();
      const sizes = [];
      let totalLines = 0;
      for (const file of out.files) {
        let buf;
        try { buf = await readFile(file); } catch { continue; }
        if (isBinary(buf)) continue;
        const lines = buf.toString("utf8").split(/\r?\n/).length;
        totalLines += lines;
        const lang = langOf(file);
        if (!byLang.has(lang)) byLang.set(lang, { language: lang, files: 0, lines: 0 });
        const rec = byLang.get(lang);
        rec.files += 1;
        rec.lines += lines;
        sizes.push({ file: relative(root, file), lines });
      }
      const languages = [...byLang.values()].sort((a, b) => b.lines - a.lines);
      const largestFiles = sizes.sort((a, b) => b.lines - a.lines).slice(0, 20);
      return { totalFiles: sizes.length, totalLines, languages, largestFiles };
    },
  }));
}

export { apply, inject, name };

#!/usr/bin/env node
import readline from "node:readline";
import { chromium } from "/home/mrmoe28/Downloads/eko-capture/node_modules/playwright/index.mjs";

let browser, page;
const tools = [
  { name: "browser_tabs", description: "List open browser tabs", inputSchema: { type:"object", properties:{} } },
  { name: "browser_navigate", description: "Navigate the active tab to a URL", inputSchema: { type:"object", properties:{ url:{type:"string"} }, required:["url"] } },
  { name: "browser_snapshot", description: "Read the active page URL, title, and visible text", inputSchema: { type:"object", properties:{} } },
  { name: "browser_click", description: "Click a visible element by accessible role/name or text", inputSchema: { type:"object", properties:{ text:{type:"string"}, role:{type:"string"} }, required:["text"] } },
  { name: "browser_type", description: "Type into an input or contenteditable element using real keyboard events", inputSchema: { type:"object", properties:{ selector:{type:"string"}, text:{type:"string"}, slowly:{type:"boolean"} }, required:["selector","text"] } },
  { name: "browser_evaluate", description: "Run a small JavaScript expression in the active page and return its JSON-safe result", inputSchema: { type:"object", properties:{ expression:{type:"string"} }, required:["expression"] } },
  { name: "browser_upload", description: "Set a file on a file input", inputSchema: { type:"object", properties:{ selector:{type:"string"}, path:{type:"string"} }, required:["path"] } },
  { name: "browser_screenshot", description: "Save a screenshot of the active page", inputSchema: { type:"object", properties:{ path:{type:"string"} }, required:["path"] } }
];
async function active() {
  if (!browser) browser = await chromium.connectOverCDP(process.env.CDP_URL || "http://127.0.0.1:9222");
  const ctx = browser.contexts()[0];
  page ||= ctx.pages().find(p => /^https?:/.test(p.url())) || await ctx.newPage();
  return page;
}
const result = (text) => ({ content:[{type:"text",text}] });
async function call(name, a) {
  if (name === "browser_tabs") { await active(); const pages=browser.contexts()[0].pages(); const tabs=[]; for (let i=0;i<pages.length;i++) tabs.push({index:i,url:pages[i].url(),title:await pages[i].title().catch(()=>"")}); return result(JSON.stringify(tabs,null,2)); }
  const p = await active();
  if (name === "browser_navigate") { await p.goto(a.url,{waitUntil:"domcontentloaded"}); return result(`Navigated to ${p.url()}`); }
  if (name === "browser_snapshot") return result(JSON.stringify({url:p.url(),title:await p.title(),text:(await p.locator("body").innerText()).slice(0,20000)},null,2));
  if (name === "browser_click") { const loc=a.role ? p.getByRole(a.role,{name:a.text}).first() : p.getByText(a.text,{exact:true}).first(); await loc.click({timeout:10000}); return result(`Clicked ${a.text}`); }
  if (name === "browser_type") { const loc=a.selector ? p.locator(a.selector).first() : p.locator("textarea,input,[contenteditable=true]").first(); await loc.click(); await loc.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await loc.press("Backspace"); await loc.pressSequentially(a.text, {delay:a.slowly ? 35 : 0}); return result("Typed input"); }
  if (name === "browser_evaluate") { const value = await p.evaluate((expression) => { const fn = new Function(`return (${expression})`); return fn(); }, a.expression); return result(JSON.stringify(value ?? null)); }
  if (name === "browser_upload") { await p.locator(a.selector || "input[type=file]").first().setInputFiles(a.path); return result(`Uploaded ${a.path}`); }
  if (name === "browser_screenshot") { await p.screenshot({path:a.path,fullPage:false}); return result(`Saved screenshot to ${a.path}`); }
  throw new Error(`Unknown tool ${name}`);
}
const rl=readline.createInterface({input:process.stdin});
rl.on("line", async line=>{ try { const q=JSON.parse(line); let r; if(q.method==="initialize") r={protocolVersion:"2024-11-05",capabilities:{tools:{}},serverInfo:{name:"buzz-youtube-browser",version:"0.1.0"}}; else if(q.method==="notifications/initialized") return; else if(q.method==="tools/list") r={tools}; else if(q.method==="tools/call") r=await call(q.params.name,q.params.arguments||{}); else r={}; process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:q.id,result:r})+"\n"); } catch(e){ process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:JSON.parse(line).id,error:{code:-32603,message:e.message}})+"\n"); }});

// Shared by the desktop export and the archive. Bundle contents are always plain text.
export function validateMeeting(data) {
  function requireValue(ok) { if (!ok) throw new Error("Invalid meeting file or broken source link."); }
  const text = s => typeof s === "string" && s.length <= 200000;
  const list = a => Array.isArray(a) && a.length <= 25000;
  requireValue(data?.format === "sga.meeting.v1" && text(data.id) && /^[a-f0-9]{64}$/.test(data.id)
    && Number.isSafeInteger(data.revision) && data.revision >= 0);
  function refs(ids, target) {
    requireValue(list(ids) && ids.length && ids.every(id => target.has(id)));
  }
  function rows(items, target) {
    requireValue(list(items) && items.length);
    const ids = new Set();
    for (const row of items) {
      requireValue(typeof row?.id === "string" && /^\d+(:\d+)?$/.test(row.id) && !ids.has(row.id));
      ids.add(row.id);
      requireValue("header" in row ? text(row.header) : (text(row.speaker) && text(row.text)
        && (row.start === null || (Number.isFinite(row.start) && row.start>=0 && row.start<8640000))));
      if (target) refs(row.sources, target);
    }
    return ids;
  }
  const prose = rows(data.prose, rows(data.raw));
  const m = data.minutes;
  requireValue(list(m?.front) && m.front.length && m.front.every(text) && list(m.sections));
  function nodes(items, depth) {
    requireValue(depth < 15 && list(items));
    for (const n of items) {
      requireValue(text(n.text));
      if (n.entry != null || n.sources) refs(n.sources, prose);
      nodes(n.children, depth + 1);
    }
  }
  for (const section of m.sections) {
    requireValue(text(section.title));
    nodes(section.items, 0);
  }
  return data;
}

export function meetingMarkdown(data, tab) {
  const out = [];
  if (tab === "minutes") {
    const m = data.minutes;
    out.push(...m.front.slice(0,-1).map(t=>"**"+t+"**"), "# "+m.front.at(-1));
    function numbered(items, indent="") {
      return items.flatMap((n,i)=>{
        const prefix = (i+1)+". ";
        return [indent+prefix+n.text, ...numbered(n.children,indent+" ".repeat(prefix.length))];
      });
    }
    m.sections.forEach((section,i)=>{
      out.push("## "+(i+1)+". "+section.title);
      if (section.items.length) out.push(numbered(section.items).join("\n"));
    });
  } else {
    let last="";
    for (const r of data[tab]) {
      if ("header" in r) { out.push(r.header); last=""; continue; }
      const name=r.speaker && (r.speaker!==last || (tab==="raw" && r.explicit)) ? r.speaker+": " : "";
      out.push(name+r.text);
      last=r.speaker;
    }
  }
  return out.join("\n\n")+"\n";
}

const labels={minutes:"Minutes",prose:"Prose",raw:"Raw"};
const sizeLimit=8*1024*1024;
function node(tag, text="", cls="") {
  const el=document.createElement(tag);
  el.textContent=text;
  if (cls) el.className=cls;
  return el;
}
function button(label, click, cls="") {
  const b=node("button",label,cls);
  b.type="button";
  b.onclick=click;
  return b;
}
function download(text,name,type) {
  const a=node("a");
  a.href=URL.createObjectURL(new Blob([text],{type}));
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
const clock=t=>t==null ? "Untimed" : new Date(t*1000).toISOString().slice(11,19);

export function mountMeeting(container, initial=null, grant=null) {
  const host=node("div","","meetingReader");
  const bar=node("div","","mrBar"), nav=node("nav"), actions=node("div","","mrActions");
  const status=node("span","","mrStatus"), trail=node("div","","mrTrail");
  const paper=node("article"), empty=node("div","","mrWelcome");
  const file=node("input");
  file.type="file"; file.accept=".json"; file.hidden=true;
  const edit=button("Edit",()=>{editing=!editing; setEditing();},"mrPrimary");
  const exportFile=button("Export meeting",()=>download(JSON.stringify(data,null,2),filename(),"application/json"));
  const saveAs=button("Save as…",()=>pick(true));
  const open=button("Open file",()=>pick(false));
  const md=button("Save .md",()=>download(meetingMarkdown(data,tab),
    tab==="raw"?"raw.transcript.md":tab+".md","text/markdown;charset=utf-8"));
  const print=button("Print",()=>window.print());
  const retry=button("Retry",async()=>{
    if (!grant || dirty) return flush();
    try {
      const result=await pc();
      if (!dirty && !writing) { unavailable=false; load(result.data); }
    } catch { message("PC offline · Start Voice Review and retry",true); }
  });
  const tabs={};
  const stack=[], positions={};
  let data, tab="minutes", editing=false, handle=null, diskText="", cacheKey="", requested=0;
  let dirty=false, writing=false, timer, unavailable=false, disposed=false, conflict=false;
  let lastBackup=true, baseline="", lookup;
  status.setAttribute("role","status");
  nav.setAttribute("aria-label","Meeting views");
  for (const [name,label] of Object.entries(labels)) {
    const b=button(label,()=>{stack.length=0; show(name);});
    tabs[name]=b; nav.append(b);
  }
  actions.append(edit,exportFile,md,print);
  if (!initial) actions.append(open);
  if (window.showSaveFilePicker && !grant) actions.append(saveAs);
  const line=node("div","","mrLine");
  line.append(nav,actions);
  const info=node("div","","mrInfo");
  info.append(trail,status,retry);
  bar.append(line,info);
  empty.append(node("h2","Open a meeting file"),
    node("p","Choose a .meeting.json file from your computer or a synced Google Drive folder. The file stays on your device."),
    button("Choose file",()=>pick(false),"mrPrimary"));
  host.append(bar,empty,paper,file);
  container.replaceChildren(host);
  bar.hidden=paper.hidden=true;
  retry.hidden=true;
  function message(msg,failed=false) {
    status.textContent=msg;
    status.classList.toggle("mrError",failed);
    retry.hidden=!failed || conflict || (!grant && !handle);
    if (!data && failed) empty.querySelector("p").textContent=msg;
  }
  function filename() {return "minutes-"+data.id.slice(0,10)+".meeting.json";}
  async function pc(body={}) {
    const response=await fetch("http://127.0.0.1:"+grant.port+"/publication",{
      method:"POST", credentials:"omit", headers:{"Content-Type":"text/plain"},
      body:JSON.stringify({...grant,...body}),signal:AbortSignal.timeout(6500)
    });
    const result=await response.json();
    if (result.error || !response.ok) throw new Error(result.error || "Could not save.");
    return result;
  }
  function cache() {
    try {
      localStorage.setItem(cacheKey,JSON.stringify({baseline,data}));
      lastBackup=true;
    } catch { lastBackup=false; }
  }
  function changed() {
    requested++; dirty=true;
    clearTimeout(timer);
    if (!handle) cache();
    if (conflict) return;
    message("Saving…");
    timer=setTimeout(flush,380);
  }
  async function flush() {
    if (writing || conflict || !data) return;
    clearTimeout(timer);
    writing=true;
    const batch=requested;
    try {
      if (grant) {
        const result=await pc({data});
        if (result.conflict) {
          conflict=true;
          message("A newer copy exists. Export your edits before reopening.",true);
          return;
        }
        data.revision=result.revision;
        unavailable=false;
        if (requested===batch) {
          try { localStorage.removeItem(cacheKey); } catch { /* storage may be blocked */ }
        } else cache();
      } else if (handle) {
        const current=await handle.getFile();
        if (current.size>sizeLimit || await current.text()!==diskText) {
          conflict=true;
          message("File changed elsewhere. Export your copy to keep both.",true);
          return;
        }
        const next=JSON.stringify({...data,revision:data.revision+1},null,2);
        const stream=await handle.createWritable();
        await stream.write(next);
        await stream.close();
        diskText=next;
        data.revision++;
      } else if (!lastBackup) {
        throw new Error("Storage unavailable. Export to keep changes.");
      }
      if (batch===requested) {
        dirty=false;
        message(grant ? "Saved on this PC" : handle ? "Saved to "+handle.name : "Saved in this browser · Export to keep a file");
      }
    } catch (err) {
      unavailable=true;
      message(grant && lastBackup ? "Browser backup only · Start Voice Review and retry"
        : "Save failed. Export your edits. "+err.message,true);
    } finally {
      writing=false;
      if (requested!==batch && !conflict) void flush();
    }
  }
  async function pick(save) {
    try {
      if (writing || dirty) {
        await flush();
        if (writing || dirty) return message("Finish saving or export your changes before switching files.",true);
      }
      if (!save && !window.showOpenFilePicker) return file.click();
      const opts={types:[{description:"Meeting document",accept:{"application/json":[".json"]}}]};
      if (save) {
        const dest=await window.showSaveFilePicker({...opts,suggestedName:filename()});
        const stream=await dest.createWritable();
        const text=JSON.stringify(data,null,2);
        await stream.write(text); await stream.close();
        handle=dest; diskText=text; conflict=false;
        message("Saved to "+dest.name);
      } else {
        const [source]=await window.showOpenFilePicker(opts);
        await loadFile(await source.getFile(),source);
      }
    } catch (err) {
      if (err.name!=="AbortError") message("Could not open or save file. "+err.message,true);
    }
  }
  async function loadFile(source, dest=null) {
    if (source.size>sizeLimit) throw new Error("Meeting files must be under 8 MB.");
    const text=await source.text();
    const next=validateMeeting(JSON.parse(text));
    if (dest) {
      try { if (await dest.requestPermission({mode:"readwrite"})!=="granted") dest=null; }
      catch { dest=null; }
    }
    diskText=text; handle=dest;
    load(next);
  }
  file.onchange=async()=>{
    try { if (file.files[0]) await loadFile(file.files[0]); }
    catch { message("Choose a valid .meeting.json export.",true); }
    file.value="";
  };
  function load(next) {
    data=validateMeeting(next);
    cacheKey="sga-meeting-v1:"+(grant?"pc:":initial?"archive:":"file:")+data.id;
    baseline=grant || handle ? "" : JSON.stringify(next);
    editing=false; dirty=false; conflict=false;
    let recovered=false;
    if (!handle) {
      try {
        const backup=JSON.parse(localStorage.getItem(cacheKey));
        const cached=backup?.data;
        if (cached && backup.baseline===baseline && cached.id===data.id && cached.revision===data.revision) {
          data=validateMeeting(cached);
          recovered=true;
        }
      } catch { /* Start with the file when private storage is unavailable. */ }
    }
    lookup={};
    for (const name of ["raw","prose"]) lookup[name]=new Map(data[name].map(r=>[r.id,r]));
    stack.length=0;
    for (const name of Object.keys(labels)) positions[name]=0;
    bar.hidden=paper.hidden=false; empty.hidden=true;
    message(grant ? "Saved on this PC" : handle ? "Autosave to "+handle.name :
      recovered ? "Restored browser edits · Export to keep a file" : "Local edits · Export to keep a file");
    if (unavailable) message("PC offline · Start Voice Review and retry",true);
    show("minutes",null,false);
    if (recovered && grant) changed();
  }
  function field(parent, key, tag="span", cls="") {
    const el=node(tag,parent[key],"mrField "+cls);
    el.oninput=()=>{
      parent[key]=el.innerText.replace(/\r/g,"");
      changed();
    };
    el.onblur=()=>{if (dirty) void flush();};
    return el;
  }
  function setEditing() {
    if (!stack.length) trail.textContent=editing?"Edit any highlighted text":"";
    edit.textContent=editing?"Done":"Edit";
    edit.setAttribute("aria-pressed",String(editing));
    host.classList.toggle("mrEditing",editing);
    for (const e of paper.querySelectorAll(".mrField")) {
      e.contentEditable=editing?"plaintext-only":"false";
      if (e.tagName==="H3") {
        const raw=lookup[tab].get(e.parentElement.dataset.row).header;
        e.textContent=editing?raw:raw.replace(/^#+\s*|\*+/gm,"");
      }
    }
    if (!editing && dirty) void flush();
  }
  function sources(ids, target) {
    const details=node("details");
    const title=node("summary",labels[target]+" · "+ids.length);
    title.title="Source passages";
    details.append(title);
    const links=node("div","","evidence");
    for (const id of ids) {
      const row=lookup[target].get(id);
      const link=button("",()=>{
        stack.push({tab,source:details.closest("[data-row]").dataset.row});
        show(target,id);
      },"mrJump");
      link.append(node("b","header" in row ? "Heading" : row.speaker),
        node("time",clock(row.start)),node("span","Open "+labels[target].toLowerCase()+" →"),
        node("p",row.header??row.text));
      links.append(link);
    }
    details.append(links);
    return details;
  }
  function listing(items, prefix) {
    const list=node("ol");
    items.forEach((item,i)=>{
      const li=node("li");
      li.dataset.row=prefix+"-"+i;
      li.append(field(item,"text"));
      if (item.sources) li.append(sources(item.sources,"prose"));
      if (item.children.length) li.append(listing(item.children,li.dataset.row));
      list.append(li);
    });
    return list;
  }
  function show(name, focus=null, move=true, back=null) {
    if (move) positions[tab]=window.scrollY;
    tab=name;
    paper.replaceChildren();
    paper.className=name;
    trail.replaceChildren();
    if (stack.length) {
      const prev=stack.at(-1);
      trail.append(button("← Back to "+labels[prev.tab],()=>{
        stack.pop();
        show(prev.tab,prev.source,true,prev);
      }));
    } else trail.textContent=editing?"Edit any highlighted text":"";
    for (const [k,b] of Object.entries(tabs)) b.setAttribute("aria-pressed",String(k===name));
    if (name==="minutes") {
      const m=data.minutes;
      const head=node("div","","letterhead");
      m.front.forEach((_,i)=>head.append(field(m.front,i,"div")));
      paper.append(head);
      m.sections.forEach((s,i)=>{
        const h=node("h2",(i+1)+". ");
        h.append(field(s,"title"));
        paper.append(h,listing(s.items,"m"+i));
      });
    } else {
      for (const row of data[name]) {
        const entry=node("section");
        entry.dataset.row=row.id;
        if ("header" in row) {
          entry.className="mrHeading";
          entry.append(field(row,"header","h3"));
        } else entry.append(field(row,"speaker","b"),node("time",clock(row.start)),field(row,"text","p"));
        if (name==="prose") entry.append(sources(row.sources,"raw"));
        paper.append(entry);
      }
    }
    setEditing();
    if (focus!==null) {
      const el=paper.querySelector('[data-row="'+CSS.escape(focus)+'"]');
      if (back) {
        const details=el.querySelector("details");
        if (details) details.open=true;
      }
      el.classList.add("mrTarget");
      el.tabIndex=-1;
      el.focus({preventScroll:true});
      el.scrollIntoView({block:"center"});
      if (el.getBoundingClientRect().top<bar.getBoundingClientRect().bottom) el.scrollIntoView({block:"start"});
    } else if (move) window.scrollTo(0,positions[name]||0);
  }
  function guard(event) {
    if ((dirty || writing) && (grant || handle || !lastBackup)) {
      event.preventDefault(); event.returnValue="";
    }
  }
  function hide() { if (document.hidden && dirty) void flush(); }
  window.addEventListener("beforeunload",guard);
  document.addEventListener("visibilitychange",hide);
  if (initial && grant) {
    empty.textContent="Opening saved meeting…";
    pc().then(res=>{if (!disposed) load(res.data);}).catch(()=>{
      if (disposed) return;
      unavailable=true; load(initial);
    });
  } else if (initial) load(initial);
  return ()=>{
    disposed=true; clearTimeout(timer);
    if (dirty) void flush();
    window.removeEventListener("beforeunload",guard);
    document.removeEventListener("visibilitychange",hide);
    host.remove();
  };
}

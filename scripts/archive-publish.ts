import {classifyDocument} from '../lib/kinds';
/** Resumable full-archive publication. Vision results never replace raw OCR evidence. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {cleanArchiveTranscription} from '../lib/archive-transcription';
import {releaseHold,requiresReview} from '../lib/release-review';
import {redactPersonalData,isPersonalDocument} from '../lib/archive-redaction';
import {readArchiveWord} from './archive-word';
import {sameWords,splitSources} from '../lib/docx-refresh';
process.loadEnvFile('.env');process.env.AI_API_KEY='';process.env.ADMINISTRATOR_LOOKUP_ENABLED='false';
const base='.archive-local/';
type File={id:string;name:string;webViewLink:string;mimeType:string;folderPath:string};
type Chain={title:string;dateLabel:string;start:number;end:number;missingImages?:string[];files:File[]};
type Vision={id:string;status:string;content:string;nonDocument:boolean;uncertainties:string[];sensitiveFlags:string[];handwritten:boolean};
type Native=File&{status:string;localPath:string;sha256:string;content:string;flags:string[];quality:string[];error?:string;parts:{content:string;method:string;visionId?:string}[]};
type RecordData={key:string;title:string;source:string;mimeType:string;folderPath:string;content:string;description:string;sessionNumber:number|null;datedAt:Date|null;flags:string[];quality:string[];sourceIds:string[]};
async function readJson<T>(name:string):Promise<T>{return JSON.parse(await readFile(base+name,'utf8')) as T;}
function assemble(parts:string[]){let text='';for(const raw of parts){const part=raw.trim();if(!part)continue;
 if(text&&/[a-z]-$/.test(text)&&/^[a-z]/.test(part))text=text.slice(0,-1)+part;
 else if(text&&!/[.!?:;\]\d]$/.test(text)&&/^[a-z]/.test(part))text+=' '+part;
 else text+=(text?'\n\n':'')+part;
 }return text;}
function withSources(content:string,files:File[]){return content.trim()+'\n\n## Sources\n\n'+files.map(f=>`[${f.name}](${f.webViewLink})`).join(' · ');}
function exactDate(label:string){const clean=label.replace(/(\d)(st|nd|rd|th)\b/g,'$1');if(!/^[A-Z][a-z]+ \d{1,2},? (?:19|20)\d{2}$/.test(clean))return null;const date=new Date(clean+' 12:00:00 GMT');return Number.isNaN(date.getTime())?null:date;}
function argument(name:string){const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:undefined;}
// Legislative codes such as SGA-B-1819.05, SGA-B-19.20.55 or 2223.X name the session.
function sessionFromCode(title:string){const m=/\b(?:SGA[-. ]*[BR][-. ]*|B-|Bill\s+)(\d{2})\.?(\d{2})\b/i.exec(title);if(!m||Number(m[2])!==Number(m[1])+1)return null;return 2000+Number(m[1])-1912;}
function sessionFromFolder(folderPath:string){
 const years=[...folderPath.matchAll(/(?<!\d)((?:19|20)\d{2})\s*[-–]\s*((?:19|20)?\d{2})(?!\d|-\d)/g)]
  .filter(([,start,end])=>Number(end)===(end.length===2?(Number(start)+1)%100:Number(start)+1));
 return years.length?Number(years[years.length-1][1])-1912:null;
}
function titleFor(f:File,content:string){const base=f.name.replace(/\.(docx?|pdf|pptx?|xlsx?|csv|html?|pages|jpe?g|png)$/i,'');if(!/^screencapture-/i.test(f.name))return base;const lines=content.split('\n');const clean=(l:string)=>l.replace(/^#+\s*|[*_]/g,'').trim();const heading=[...lines.filter(l=>/^#/.test(l)),...lines].map(clean).find(l=>l.length>8);return heading?heading.replace(/:$/,'').slice(0,160):base;}
function bodyKey(content:string){return content.split('\n## Sources\n')[0].toLowerCase().replace(/[^a-z0-9]/g,'');}
async function main(){
 const apply=process.argv.includes('--apply');const prepared:RecordData[]=[];const pending:{key:string;title:string;reason:string}[]=[];
 const manifest=argument('--manifest');const prefix=manifest?argument('--prefix')??'manifest':'';const out=(name:string)=>base+(prefix?prefix+'-':'')+name;
 const aliases=await readJson<Record<string,string[]>>('native-vision-aliases.json').catch(()=>({}));const canonical=new Map<string,string>();for(const [id,others] of Object.entries(aliases))for(const other of others)canonical.set(other,id);
 async function vision(id:string){const result=await readJson<Vision>('vision/'+(canonical.get(id)??id)+'.json');if(result.status!=='complete')throw Error('Vision review pending: '+id);return result;}
 const chains=manifest?[]:await readJson<Chain[]>('chains-plan.json');
 for(const g of chains){try{
  const pages=await Promise.all(g.files.map(f=>vision(f.id)));
  const content=assemble(pages.map(p=>p.content));if(!content.trim())throw Error('No readable primary document');
  const quality=pages.flatMap((p,i)=>p.uncertainties.map(q=>g.files[i].name+': '+q));const stated=/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/.exec(pages[0]?.content.slice(0,250)||'');const reportDate=exactDate(g.dateLabel);if(stated&&reportDate){const year=Number(stated[3])<100?1900+Number(stated[3]):Number(stated[3]);if(reportDate.getUTCFullYear()!==year||reportDate.getUTCMonth()+1!==Number(stated[1])||reportDate.getUTCDate()!==Number(stated[2]))quality.push('Unresolved date discrepancy: archive report says '+g.dateLabel+'; transcribed heading reads '+stated[0]);}if(g.missingImages?.length)quality.push('Image sequence gaps: '+g.missingImages.join(', ')+' (not present locally or in Drive)');
  prepared.push({key:'archive-chain:'+g.files[0].id,title:g.title,source:g.files[0].webViewLink,mimeType:'text/markdown',folderPath:'Selections of JHU Student Council Archives',content:withSources(content,g.files),description:`${g.dateLabel||'Undated'}. Image-reviewed transcription of ${g.files.length} archival photographs.${quality.length?' Some readings require review.':''}`,sessionNumber:null,datedAt:exactDate(g.dateLabel),flags:[...new Set(pages.flatMap(p=>p.sensitiveFlags))],quality,sourceIds:g.files.map(f=>f.id)});
 }catch(e){pending.push({key:'archive-chain:'+g.files[0].id,title:g.title,reason:String(e)});}}
 const matched=await readJson<File[]>(manifest??'past-matches.json');
 const wordFiles=new Map<string,Native>();
 for(const f of matched){try{
  const doc=await readJson<Native>('native/'+f.id+'.json');
  if(doc.parts?.length===1&&doc.parts[0].method==='Word XML')wordFiles.set(f.id,doc);
  if(doc.status==='non-document'){pending.push({key:f.id,title:f.name,reason:'Media/container asset; inventoried, not a text document'});continue;}
  if(doc.status==='error')throw Error(doc.error||'Extraction error');
  const parts:string[]=[];const flags=[...(doc.flags||[])];const quality=[...(doc.quality||[])];
  for(const part of doc.parts||[]){if(part.visionId){const p=await vision(part.visionId);parts.push(p.content);flags.push(...p.sensitiveFlags);quality.push(...p.uncertainties);}else parts.push(part.method==='embedded PDF text'?cleanArchiveTranscription([part.content]):part.content);}
  if(doc.parts.some(p=>p.method==='Form response CSV in source ZIP'))flags.push('Form responses: review personal/contact information and free-text answers');
  if(/(?:application.*responses|survey.*data|attendance|roster|personal.*information)/i.test(f.name))flags.push('Personal responses or roster: review named individuals and contact details');
  const sessionNumber=sessionFromCode(f.name)??sessionFromFolder(f.folderPath);
  const content=assemble(parts);
  prepared.push({key:f.id,title:titleFor(f,content),source:f.webViewLink,mimeType:f.mimeType,folderPath:f.folderPath,content:content.trim()?withSources(content,[f]):'',description:doc.status==='source-defect'?'Source file contains no document body; see original.':doc.status==='empty'?'Source contains no extractable text; see original.':quality.length?'Archived source transcription; some passages require review.':'Archived document transcribed from the linked original.',sessionNumber,datedAt:null,flags:[...new Set(flags)],quality,sourceIds:[f.id]});
 }catch(e){pending.push({key:f.id,title:f.name,reason:String(e)});}}
 // Explicitly numbered PDF parts form a single document. Do not merge other
 // similarly named files or alternative file formats.
 const groups=new Map<string,RecordData[]>();for(const r of prepared){if(r.mimeType!=='application/pdf')continue;const title=r.title.replace(/\s+pt\.?\s*\d+\s*$/i,'');const key=r.folderPath+'|'+title.toLowerCase();groups.set(key,[...(groups.get(key)||[]),r]);}
 const expectedGroups=new Map<string,File[]>();for(const f of matched){if(f.mimeType!=='application/pdf')continue;const title=f.name.replace(/\.pdf$/i,'').replace(/\s+pt\.?\s*\d+\s*$/i,'');const key=f.folderPath+'|'+title.toLowerCase();expectedGroups.set(key,[...(expectedGroups.get(key)||[]),f]);}
 const removed=new Set<string>();
 for(const [key,values] of groups){const expected=expectedGroups.get(key)||[];if(expected.length>1&&expected.some(f=>/\spt\.?\s*\d+\.pdf$/i.test(f.name))&&values.length!==expected.length){for(const v of values){removed.add(v.key);pending.push({key:v.key,title:v.title,reason:'Waiting for every numbered PDF part before publication'});}}}
 for(const values of groups.values())if(values.length>1&&values.some(r=>/\spt\.?\s*\d+$/i.test(r.title))){values.sort((a,b)=>Number(/pt\.?\s*(\d+)$/i.exec(a.title)?.[1]||1)-Number(/pt\.?\s*(\d+)$/i.exec(b.title)?.[1]||1));const first=values[0];first.title=first.title.replace(/\s+pt\.?\s*\d+\s*$/i,'');const body=assemble(values.map(v=>v.content.split('\n\n## Sources\n')[0]));const sources=values.map(v=>({id:v.key,name:v.title,webViewLink:v.source,mimeType:v.mimeType,folderPath:v.folderPath}));first.content=withSources(body,sources);first.flags=[...new Set(values.flatMap(v=>v.flags))];first.quality=values.flatMap(v=>v.quality);first.sourceIds=values.flatMap(v=>v.sourceIds);for(const other of values.slice(1))removed.add(other.key);}
 const duplicates:{key:string;title:string;duplicateOf:string;duplicateTitle:string}[]=[];
 if(manifest){
  // New folders often repeat files already imported from earlier archives.
  // Identical text is skipped; differing versions are published as separate records.
  const {prisma}=await import('../lib/prisma');
  const keys=prepared.map(r=>r.key);
  // A blank archive record already has its own URL and needs its text restored
  // even when another copy has the same body.
  const repairs=new Set((await prisma.document.findMany({where:{driveFileId:{in:keys},discoveredVia:'archive',content:''},select:{driveFileId:true}})).map(d=>d.driveFileId));
  const existing=await prisma.document.findMany({where:{driveFileId:{notIn:keys}},select:{id:true,title:true,content:true}});
  const known=new Map<string,{id:string;title:string}>();for(const d of existing){const k=bodyKey(d.content);if(k.length>40&&!known.has(k))known.set(k,d);}
  for(const r of prepared){const k=bodyKey(r.content);if(k.length<=40||removed.has(r.key))continue;const match=known.get(k);
   if(match){if(repairs.has(r.key))continue;removed.add(r.key);duplicates.push({key:r.key,title:r.title,duplicateOf:match.id,duplicateTitle:match.title});}
   else known.set(k,{id:'pending:'+r.key,title:r.title});}
 }
 const candidates=prepared.filter(r=>!removed.has(r.key));
 if(manifest)await writeFile(out('duplicates.json'),JSON.stringify(duplicates,null,2));
 // Compare duplicates on the plain transcript above. Word indentation carries
 // list depth, so never send structured Word records through whitespace reflow.
 const reflow=candidates.filter(r=>!wordFiles.has(r.key));
 await writeFile(out('format-input.json'),JSON.stringify(reflow));
 for(const r of reflow){try{const f=await readJson<{original:string;content:string}>('formatted/'+createHash('sha256').update(r.key).digest('hex')+'.json');if(f.original===r.content&&f.content.replace(/\s/g,'')===r.content.replace(/\s/g,''))r.content=f.content;}catch{}}
 for(const r of candidates){
  const file=wordFiles.get(r.key);
  if(!file)continue;
  try{
   const markdown=await readArchiveWord(r.key,file);
   r.content=markdown+'\n\n'+splitSources(r.content).sources;
  }
  catch{r.quality.push('Word layout could not be verified against the original. Retained XML transcription.');}
 }
 // After formatting, whose cache is keyed by the unredacted transcription.
 const records:RecordData[]=[];
 for(const r of candidates){
  r.content=redactPersonalData(r.content,{personal:isPersonalDocument(r.title)});
  const hold=releaseHold(r.key,r.title,r.content,r.flags);
  if(hold){pending.push({key:r.key,title:r.title,reason:'Private review required. Publication digest '+hold});continue;}
  // A release approves the filtered transcription only.
  if(requiresReview(r.title,r.content,r.flags))r.source='';
  records.push(r);
 }
 await writeFile(out('publication-pending.json'),JSON.stringify(pending,null,2));
 if(!apply){console.log({ready:records.length,pending:pending.length,duplicates:duplicates.length});if(manifest)await (await import('../lib/prisma')).prisma.$disconnect();return;}
 const {prisma}=await import('../lib/prisma');const {recordDocumentVersion}=await import('../lib/document-version-history');const {indexDocumentPassages}=await import('../lib/search');const {reanchorDocument}=await import('../lib/sync');
 const report:{key:string;title:string;status:string;id?:string;flags?:string[];quality?:string[];sourceIds?:string[];error?:string}[]=[];
 await mkdir(base+'publish-backups',{recursive:true});let next=0;
 async function worker(){while(next<records.length){const r=records[next++];try{
  const existing=await prisma.document.findUnique({where:{driveFileId:r.key}});const hash=createHash('sha256').update(r.content).digest('hex');
  if(existing&&existing.discoveredVia!=='archive'){report.push({key:r.key,title:r.title,id:existing.id,status:'existing-site-record',flags:r.flags,quality:r.quality,sourceIds:r.sourceIds});continue;}
  if(existing?.source==='')r.source='';
  if(existing?.source && !r.source)await prisma.document.update({where:{id:existing.id},data:{source:''},select:{id:true}});
  // A formatting refresh must move citations spanning multiple list items.
  if(existing?.content&&existing.contentHash!==hash&&wordFiles.has(r.key)&&sameWords(splitSources(existing.content).body,splitSources(r.content).body)){
   report.push({key:r.key,title:r.title,id:existing.id,status:'existing-word-record',quality:[...r.quality,'Use refresh-docx.ts --local for a citation-checked formatting refresh.']});continue;
  }
  if(existing&&existing.contentHash!==hash)await writeFile(base+'publish-backups/'+existing.id+'-'+existing.contentHash+'.json',JSON.stringify(existing));
  const document=await prisma.$transaction(async tx=>{
   if(existing&&existing.contentHash===hash)return existing;
   const data={kind:existing?.kind && existing.kind!=='unknown' ? existing.kind : classifyDocument({name:r.title,folderPath:r.folderPath,driveFileId:r.key,content:r.content,mimeType:r.mimeType}),title:r.title,displayTitle:r.title,source:r.source,mimeType:r.mimeType,folderPath:r.folderPath,description:r.description,sessionNumber:r.sessionNumber,datedAt:existing?.datedAt ?? r.datedAt,content:r.content,contentHash:hash,discoveredVia:'archive',lastSyncedAt:new Date()};
   let d;if(existing){const updated=await tx.document.updateMany({where:{id:existing.id,contentHash:existing.contentHash},data});if(updated.count!==1)throw Error('Concurrent document change');d={...existing,...data};}else d=await tx.document.create({data:{driveFileId:r.key,...data}});
   const revision=await tx.documentRevision.upsert({where:{documentId_contentHash:{documentId:d.id,contentHash:hash}},create:{documentId:d.id,title:d.title,content:r.content,contentHash:hash},update:{}});await recordDocumentVersion(tx,revision.id,null,'published');
   await tx.documentSummary.updateMany({where:{documentId:d.id,status:{in:['fresh','empty']}},data:{status:'stale'}});return d;
  });
  await reanchorDocument(document.id,r.content);await indexDocumentPassages(document.id,r.content);
  report.push({key:r.key,title:r.title,id:document.id,status:existing?(existing.contentHash===hash?'unchanged':'updated'):'published',flags:r.flags,quality:r.quality,sourceIds:r.sourceIds});
 }catch(e){report.push({key:r.key,title:r.title,status:'error',error:String(e)});}
 if(report.length%25===0){console.log(`${report.length}/${records.length} published/checked`);await writeFile(out('publish-progress.json'),JSON.stringify({processed:report.length,total:records.length,errors:report.filter(r=>r.status==='error').length}));}
 }}
 try{await Promise.all(Array.from({length:4},worker));await writeFile(out('publication-report.json'),JSON.stringify(report,null,2));const review=['# Full archive review','',`${report.length} documents processed; ${pending.length} pending or non-document entries. Flags are review leads, not privacy clearance.`, ''];
 for(const r of report.filter(r=>r.flags?.length||r.quality?.length||r.error)){review.push(`## [${r.title}](https://sgaarchives.org/documents/${r.id||''})`,'',`Sensitivity: ${r.flags?.join('; ')||'No automated flag'}.`,`Text/source review: ${r.quality?.join('; ')||r.error||'No additional issue'}.`,'');}
 if(duplicates.length)review.push('## Skipped as identical to existing documents','',...duplicates.map(d=>d.duplicateOf.startsWith('pending:')?`- ${d.title} → same text as "${d.duplicateTitle}" in this folder`:`- ${d.title} → [${d.duplicateTitle}](https://sgaarchives.org/documents/${d.duplicateOf})`),'');
 await writeFile(out('ALL-REVIEW.md'),review.join('\n'));console.log({processed:report.length,pending:pending.length,errors:report.filter(r=>r.status==='error').length,flagged:report.filter(r=>r.flags?.length).length});
 }finally{await prisma.$disconnect();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

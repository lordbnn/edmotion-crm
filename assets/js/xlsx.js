/* edMotion CRM: minimal .xlsx writer (import templates with dropdowns) and reader (imports). No dependencies. */
(function(){
const enc=new TextEncoder();
const X=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
const colName=i=>{let s='';i++;while(i){const m=(i-1)%26;s=String.fromCharCode(65+m)+s;i=Math.floor((i-1)/26)}return s};
const colIndex=s=>{let n=0;for(const ch of s)n=n*26+(ch.charCodeAt(0)-64);return n-1};

/* ---------- zip (store) ---------- */
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=b=>{let c=0xFFFFFFFF;for(let i=0;i<b.length;i++)c=CRC[(c^b[i])&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0};
function zip(files){const parts=[],cen=[];let off=0;
 for(const [name,str] of files){const nb=enc.encode(name),data=enc.encode(str),crc=crc32(data);
  const lh=new DataView(new ArrayBuffer(30));lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(8,0,true);lh.setUint32(14,crc,true);lh.setUint32(18,data.length,true);lh.setUint32(22,data.length,true);lh.setUint16(26,nb.length,true);
  parts.push(new Uint8Array(lh.buffer),nb,data);
  const ch=new DataView(new ArrayBuffer(46));ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint32(16,crc,true);ch.setUint32(20,data.length,true);ch.setUint32(24,data.length,true);ch.setUint16(28,nb.length,true);ch.setUint32(42,off,true);
  cen.push(new Uint8Array(ch.buffer),nb);off+=30+nb.length+data.length}
 const cs=cen.reduce((a,b)=>a+b.length,0);const end=new DataView(new ArrayBuffer(22));end.setUint32(0,0x06054b50,true);end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);end.setUint32(12,cs,true);end.setUint32(16,off,true);
 return new Blob([...parts,...cen,new Uint8Array(end.buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})}

/* ---------- writer ----------
 cols: [{h:'Header', w:20, list:['a','b'] | null, date:true, text:true, req:true}]  */
function template(sheetName,cols,rows=1000){const name=sheetName.replace(/[\\\/\?\*\[\]:]/g,'').slice(0,31)||'Import';
 const lists=[];const dv=[];
 cols.forEach((c,i)=>{const L=colName(i),ref=`${L}2:${L}${rows+1}`;
  if(c.list&&c.list.length){const li=lists.length;lists.push(c.list);const LL=colName(li);dv.push(`<dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Not in the list" error="Choose a value from the dropdown." sqref="${ref}"><formula1>Lists!$${LL}$1:$${LL}$${c.list.length}</formula1></dataValidation>`)}
  else if(c.date)dv.push(`<dataValidation type="date" operator="greaterThan" allowBlank="1" showErrorMessage="1" errorTitle="Not a date" error="Enter a date, for example 31/12/2026." sqref="${ref}"><formula1>1</formula1></dataValidation>`)
  else if(c.num)dv.push(`<dataValidation type="decimal" operator="greaterThanOrEqual" allowBlank="1" showErrorMessage="1" errorTitle="Not a number" error="Enter a number." sqref="${ref}"><formula1>0</formula1></dataValidation>`)});
 const colsXml=cols.map((c,i)=>`<col min="${i+1}" max="${i+1}" width="${c.w||Math.max(14,Math.min(40,c.h.length+4))}" customWidth="1"${c.date?' style="2"':c.text?' style="3"':''}/>`).join('');
 const head=`<row r="1">${cols.map((c,i)=>`<c r="${colName(i)}1" t="inlineStr" s="1"><is><t>${X(c.h+(c.req?' *':''))}</t></is></c>`).join('')}</row>`;
 const sheet1=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${colsXml}</cols><sheetData>${head}</sheetData><autoFilter ref="A1:${colName(cols.length-1)}1"/>${dv.length?`<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>`:''}</worksheet>`;
 const maxLen=Math.max(1,...lists.map(l=>l.length));let lrows='';for(let r=0;r<maxLen;r++){let cells='';lists.forEach((l,ci)=>{if(r<l.length)cells+=`<c r="${colName(ci)}${r+1}" t="inlineStr"><is><t>${X(l[r])}</t></is></c>`});lrows+=`<row r="${r+1}">${cells}</row>`}
 const sheet2=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${lrows}</sheetData></worksheet>`;
 const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B6EE0"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
 const wb=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${X(name)}" sheetId="1" r:id="rId1"/><sheet name="Lists" sheetId="2" state="hidden" r:id="rId2"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${X(name)}'!$A$1:$${colName(cols.length-1)}$1</definedName></definedNames></workbook>`;
 return zip([
  ['[Content_Types].xml',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
  ['_rels/.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml',wb],
  ['xl/_rels/workbook.xml.rels',`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml',styles],
  ['xl/worksheets/sheet1.xml',sheet1],
  ['xl/worksheets/sheet2.xml',sheet2]])}

/* ---------- reader: first sheet as rows of strings; date cells as yyyy-mm-dd ---------- */
async function unzip(buf){const dv=new DataView(buf),u8=new Uint8Array(buf);let e=-1;for(let i=buf.byteLength-22;i>=Math.max(0,buf.byteLength-70000);i--){if(dv.getUint32(i,true)===0x06054b50){e=i;break}}
 if(e<0)throw new Error('This file is not a valid Excel (.xlsx) file.');const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const out={};const dec=new TextDecoder();
 for(let k=0;k<n;k++){const method=dv.getUint16(p+10,true),csize=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),lo=dv.getUint32(p+42,true);const name=dec.decode(u8.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
  if(!/\.(xml|rels)$/.test(name))continue;const ln=dv.getUint16(lo+26,true),le=dv.getUint16(lo+28,true);const data=u8.subarray(lo+30+ln+le,lo+30+ln+le+csize);
  let bytes=data;if(method===8){if(typeof DecompressionStream==='undefined')throw new Error('This browser cannot open .xlsx files. Save the sheet as CSV instead.');bytes=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())}
  out[name]=dec.decode(bytes)}
 return out}
const parseX=s=>new DOMParser().parseFromString(s,'application/xml');
async function read(file){const f=await unzip(await file.arrayBuffer());
 const wb=parseX(f['xl/workbook.xml']||'');const rels=parseX(f['xl/_rels/workbook.xml.rels']||'');const first=wb.getElementsByTagName('sheet')[0];if(!first)throw new Error('No sheet found in this file.');
 const rid=first.getAttribute('r:id')||first.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');let target='worksheets/sheet1.xml';for(const r of rels.getElementsByTagName('Relationship'))if(r.getAttribute('Id')===rid)target=r.getAttribute('Target');
 const path=target.startsWith('/')?target.slice(1):'xl/'+target.replace(/^\.\//,'');const sh=parseX(f[path]||'');
 const ss=[...parseX(f['xl/sharedStrings.xml']||'<sst/>').getElementsByTagName('si')].map(si=>[...si.getElementsByTagName('t')].map(t=>t.textContent).join(''));
 // which styles are dates
 const st=parseX(f['xl/styles.xml']||'<styleSheet/>');const custom={};for(const nf of st.getElementsByTagName('numFmt'))custom[nf.getAttribute('numFmtId')]=nf.getAttribute('formatCode')||'';
 const xfs=[...((st.getElementsByTagName('cellXfs')[0]||{getElementsByTagName:()=>[]}).getElementsByTagName('xf'))].map(x=>{const id=+x.getAttribute('numFmtId');return (id>=14&&id<=22)||(id>=45&&id<=47)||(custom[id]&&/[dy]/i.test(custom[id].replace(/"[^"]*"|\[[^\]]*\]/g,'')))});
 const rows=[];for(const r of sh.getElementsByTagName('row')){const ri=+r.getAttribute('r')-1;const row=[];for(const c of r.getElementsByTagName('c')){const ref=c.getAttribute('r')||'';const ci=colIndex(ref.replace(/[0-9]/g,''));const t=c.getAttribute('t');const v=(c.getElementsByTagName('v')[0]||{}).textContent;let val='';
   if(t==='s')val=ss[+v]??'';else if(t==='inlineStr')val=[...c.getElementsByTagName('t')].map(x=>x.textContent).join('');else if(t==='b')val=v==='1'?'Yes':'No';else if(v!=null){val=v;const si=+(c.getAttribute('s')||0);if(xfs[si]&&/^-?\d+(\.\d+)?$/.test(v)){const d=new Date(Math.round((+v-25569)*864e5));val=d.toISOString().slice(0,10)}}
   row[ci]=String(val)}
  rows[ri]=Array.from(row,x=>x??'')}
 return Array.from(rows,x=>x||[])}
window.XLSXLite={template,read,colName};
})();

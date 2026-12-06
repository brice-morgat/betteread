export type Segment = {kind:"text"|"spoiler";value:string};
type Range = { start:number; end:number };
function ranges(text:string):Range[] {
  const result:Range[]=[];
  let start=-1;
  for(let i=0;i<text.length-1;i++) {
    if(text[i]==="\\" && text[i+1]==="|"){i++;continue;}
    if(text[i]!=="|" || text[i+1]!=="|")continue;
    if(start===-1)start=i;
    else {result.push({start,end:i+2});start=-1;if(result.length===50)break;}
    i++;
  }
  return result;
}
const unescapeBars=(s:string)=>s.replace(/\\\|/g,"|");
export function parseSpoilers(text:string):Segment[]{
  const parts:Segment[]=[];
  let index=0;
  for(const {start,end} of ranges(text)){
    if(start>index)parts.push({kind:"text",value:unescapeBars(text.slice(index,start))});
    if(end-start>4)parts.push({kind:"spoiler",value:unescapeBars(text.slice(start+2,end-2))});
    index=end;
  }
  if(index<text.length)parts.push({kind:"text",value:unescapeBars(text.slice(index))});
  return parts;
}
export const hasSpoilers=(s:string)=>parseSpoilers(s).some(p=>p.kind==="spoiler");
export const redactSpoilers=(s:string,placeholder="[spoiler]")=>parseSpoilers(s).map(p=>p.kind==="spoiler"?placeholder:p.value).join("");
export const stripMarkers=(s:string)=>parseSpoilers(s).map(p=>p.value).join("");
export const toGoodreadsText=(s:string)=>parseSpoilers(s).map(p=>p.kind==="spoiler"?"<spoiler>"+p.value+"</spoiler>":p.value).join("");
export const fromGoodreadsText=(s:string)=>s.replace(/<spoiler>([\s\S]*?)<\/spoiler>/gi,"||$1||");
export function toggleSpoiler(text:string,selStart:number,selEnd:number) {
  const inside = ranges(text).find(p=>selStart>=p.start+2 && selEnd<=p.end-2);
  if(inside) return {text:text.slice(0,inside.start)+text.slice(inside.start+2,inside.end-2)+text.slice(inside.end),
    selStart:selStart-2,selEnd:selEnd-2};
  const touched = ranges(text).filter(p=>p.start<selEnd && p.end>selStart);
  let a=selStart,b=selEnd;
  if(touched.length){a=Math.min(a,touched[0].start);b=Math.max(b,touched[touched.length-1].end);}
  let middle=text.slice(a,b);
  for(const r of touched.reverse())middle=middle.slice(0,r.start-a)+middle.slice(r.start-a+2,r.end-a-2)+middle.slice(r.end-a);
  return {text:text.slice(0,a)+"||"+middle+"||"+text.slice(b),selStart:a+2,selEnd:a+2+middle.length};
}

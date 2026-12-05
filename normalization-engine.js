
import{stage}from'./contracts.js';
const MAP={semak:'review',sahkan:'verify',hantar:'submit',sediakan:'prepare',cetak:'print',pasang:'install',papar:'display',letak:'place',naikkan:'display',maklumkan:'notify',lengkapkan:'complete',masukkan:'enter',jualan:'sales',laporan:'report',esok:'tomorrow',sebelum:'before',selepas:'after'};
export class NormalizationEngine{run(ctx){const raw=String(ctx.input||'').trim(),tokens=raw.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}:]+/gu,' ').trim().split(/\s+/).filter(Boolean),canonical=tokens.map(x=>MAP[x]||x);return stage(ctx,'normalized',{normalised:{raw,tokens,canonical,text:canonical.join(' '),language:detect(raw)}})}}
function detect(s){const ms=(s.match(/\b(yang|dan|untuk|perlu|sebelum|selepas|jika|semak|sahkan)\b/gi)||[]).length,en=(s.match(/\b(the|and|for|must|before|after|if|review|verify)\b/gi)||[]).length;return ms&&en?'mixed':ms>en?'ms':'en'}

import { NemuCoreferenceEngine } from './nemu-coreference-phase4.js';

export class NemuTranslationProvider {
  constructor({endpoint='/api/translate',fetchImpl=globalThis.fetch,coreference=new NemuCoreferenceEngine(),timeoutMs=15000}={}){
    this.endpoint=endpoint;this.fetchImpl=fetchImpl;this.coreference=coreference;this.timeoutMs=timeoutMs;
  }
  async translate(text,{from='auto',to,domain='general',context='',tone='neutral',provider='auto',glossaryEntries=[],fallback=true,signal}={}){
    if(!to)throw Error('Target language is required');
    const analysis=this.coreference.resolve(text,{targetLanguage:'same',domain});
    const sourceLanguage=from==='auto'?analysis.language:from;
    if(sourceLanguage===to)return this.result(text,text,analysis,{provider:'none',fallback:false});
    const protectedPayload=protect(text,glossaryEntries.filter(x=>x.preserve));
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),this.timeoutMs);
    if(signal)signal.addEventListener('abort',()=>controller.abort(),{once:true});
    try{
      const response=await this.fetchImpl(this.endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:protectedPayload.text,from:sourceLanguage,to,domain,context:context||analysis.resolvedText,tone,provider,glossaryEntries:glossaryEntries.filter(x=>!x.preserve).map(({source,target,sourceLanguage,targetLanguage,domain})=>({source,target,sourceLanguage,targetLanguage,domain}))}),signal:controller.signal});
      if(!response.ok){const detail=await safeJson(response);throw new ProviderError(detail?.error||`Translation failed (${response.status})`,response.status,detail)}
      const data=await response.json();if(!data?.translatedText)throw new ProviderError('Provider returned no translated text',502,data);
      const translated=protectedPayload.restore(data.translatedText);
      return this.result(text,translated,analysis,{provider:data.provider||provider,fallback:false,detectedLanguage:data.detectedLanguage||sourceLanguage,usage:data.usage||null,requestId:data.requestId||null});
    }catch(error){
      if(!fallback)throw error;
      const local=analysis.translated&&analysis.targetLanguage===to?analysis.translated:text;
      return this.result(text,local,analysis,{provider:'local-fallback',fallback:true,error:error.name==='AbortError'?'Translation timed out':error.message});
    }finally{clearTimeout(timer)}
  }
  result(source,translatedText,analysis,meta){return{source,translatedText,analysis,meta,quality:{...analysis.quality,providerUsed:meta.provider,fallback:meta.fallback},warnings:[...(analysis.needsClarification||[]),...(meta.error?[meta.error]:[])]}}
}
export class ProviderError extends Error{constructor(message,status,details){super(message);this.name='ProviderError';this.status=status;this.details=details}}
function protect(text,entries){let out=String(text),tokens=[];for(const e of [...entries].sort((a,b)=>b.source.length-a.source.length)){const re=new RegExp(`(^|[^\\p{L}\\p{N}_])(${escapeRegex(e.source)})(?=$|[^\\p{L}\\p{N}_])`,'giu');out=out.replace(re,(m,prefix,term)=>{const token=`__NEMU_PROTECTED_${tokens.length}__`;tokens.push(term);return prefix+token})}return{text:out,restore:v=>String(v).replace(/__NEMU_PROTECTED_(\d+)__/g,(_,i)=>tokens[+i]||'')}}
function escapeRegex(v){return String(v).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}async function safeJson(r){try{return await r.json()}catch{return null}}

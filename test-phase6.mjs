if(!globalThis.crypto)globalThis.crypto={randomUUID:()=>String(Date.now())};const store=new Map();globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};const {NemuAmbiguityEngine}=await import('./nemu-ambiguity-phase6.js');const e=new NemuAmbiguityEngine();const cases=[
 ['Send it later.',2,'needs_answer'],
 ['Prepare the report and submit it tomorrow at 6 PM.',0,'ready'],
 ['Ask someone to approve the report.',1,'review'],
 ['Print either the poster or the report.',1,'review']
];for(const [text,min,readiness] of cases){const r=e.inspect(text);if(r.clarifyingQuestions.length<min)throw Error(`${text}: expected ${min} questions`);if(r.readiness!==readiness)throw Error(`${text}: expected ${readiness}, got ${r.readiness}`);console.log(JSON.stringify({text,readiness:r.readiness,risk:r.risk,questions:r.clarifyingQuestions}))}

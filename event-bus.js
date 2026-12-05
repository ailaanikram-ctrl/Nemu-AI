
export class EventBus{constructor(){this.handlers=new Map()}on(event,handler){const a=this.handlers.get(event)||[];a.push(handler);this.handlers.set(event,a);return()=>this.handlers.set(event,a.filter(x=>x!==handler))}async emit(event,payload){const out=[];for(const h of this.handlers.get(event)||[])out.push(await h(payload));return out}}

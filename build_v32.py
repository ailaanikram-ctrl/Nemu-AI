import json
from pathlib import Path
verbs=['prepare','review','submit','verify','approve','schedule','notify','record','update','complete','print','display','place','ensure','request','count','open','close','audit','reconcile']
objs=['sales report','stock record','safety checklist','promotional poster','delivery document','request log','cash sheet','training form','maintenance request','audit trail']
actors=['DM','BM','ABM','MP','manager','supervisor','administrator','cashier','staff','team']
times=['today','tomorrow','before 9 AM','by 6 PM','before opening','after closing','after approval','weekly','monthly','before deadline']
domains=['sales','inventory','safety','administration','operations','training','compliance','finance','communication','maintenance']
d={'schemaVersion':2,'release':'v32','phases':[]}
for b in range(1,41):
 a=[];e=[];p=[]
 for i in range(100):
  v=verbs[(i+b)%len(verbs)];o=objs[(i*3+b)%10];r=actors[(i*7+b)%10];t=times[(i*9+b)%10];z=domains[(i*5+b)%10]
  a.append({'id':f'b{b}-v-{i+1:03}','verb':v,'objectHint':o,'domain':z})
  e.append({'id':f'b{b}-e-{i+1:03}','input':f'{r} must {v} the {o} {t}.','expected':{'actor':r,'action':v,'object':o,'deadline':t,'domain':z}})
  p.append({'id':f'b{b}-p-{i+1:03}','title':f'{o.title()} plan','actor':r,'steps':[f'{v.title()} the {o}',f'Verify the {o}',f'Record completion of the {o}'],'outcome':f'{o.title()} completed','source':'preloaded_knowledge_input'})
 d['phases'].append({'phase':b,'actionVerbs':a,'builtInExamples':e,'learnedPlans':p})
d['totals']={'actionVerbs':4000,'builtInExamples':4000,'learnedPlans':4000}
Path('/mnt/data/nemu-knowledge-v32.json').write_text(json.dumps(d,indent=2))

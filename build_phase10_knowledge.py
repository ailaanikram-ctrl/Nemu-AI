import json, re, zipfile, shutil, os
from pathlib import Path
root=Path('/mnt/data')
phases={
1:('Language and context',['detect','identify','classify','normalize','translate','interpret','extract','preserve','compare','localize']),
2:('Glossary and terminology',['define','map','protect','replace','import','export','search','update','remove','prioritize']),
3:('Sentence and clause understanding',['segment','split','parse','label','connect','sequence','separate','recognize','measure','clarify']),
4:('Reference and actor resolution',['resolve','link','rank','match','trace','disambiguate','cluster','reference','infer','verify']),
5:('Translation provider integration',['request','authenticate','route','mask','restore','retry','validate','fallback','cancel','monitor']),
6:('Ambiguity and clarification',['question','narrow','select','confirm','specify','assume','pause','score','review','answer']),
7:('Task hierarchy and reasoning',['group','plan','assign','schedule','block','unblock','complete','track','promote','calculate']),
8:('Quality and correction learning',['evaluate','correct','approve','learn','score','reject','revise','audit','remember','improve']),
9:('Regression and benchmarks',['benchmark','test','measure','compare','gate','report','sample','repeat','baseline','regress']),
10:('Production and rollout',['deploy','redact','limit','flag','trace','observe','rollout','rollback','secure','retain'])
}
objects=['report','task','record','poster','checklist','request','translation','deadline','inventory','briefing']
roles=['DM','BM','ABM','MP','manager','staff','team','supplier','customer','administrator']
times=['today','tomorrow','at 6 PM','before opening','after approval','weekly','monthly','during store visits','before closing','when ready']
domains=['general','sales','inventory','safety','administration','operations','training','compliance','finance','communication']
knowledge={'schemaVersion':1,'release':'v27','phases':[]}
for p,(name,verbs) in phases.items():
    action=[]; examples=[]; plans=[]
    # 100 unique action records, 10 verbs x 10 domains
    for vi,v in enumerate(verbs):
        for di,d in enumerate(domains):
            action.append({'id':f'p{p}-verb-{vi+1:02d}-{di+1:02d}','phase':p,'type':'action_verb','verb':v,'language':'en','domain':d,'intent':name.lower(),'confidence':round(.80+((vi+di)%19)/100,2)})
    # 100 built-in examples
    for i in range(100):
        v=verbs[i%10]; obj=objects[(i//10)%10]; role=roles[(i*3+p)%10]; t=times[(i*7+p)%10]; d=domains[(i*9+p)%10]
        text=f'{role} must {v} the {obj} {t}.'
        examples.append({'id':f'p{p}-example-{i+1:03d}','phase':p,'type':'built_in_example','input':text,'expected':{'action':v,'object':obj,'actor':role,'time':t,'domain':d},'language':'en','difficulty':['basic','intermediate','advanced'][i%3]})
    # 100 learned-plan seed patterns. Marked seed, not user-learned factual history.
    for i in range(100):
        obj=objects[i%10]; v1=verbs[(i+p)%10]; v2=verbs[(i+p+3)%10]; role=roles[(i+p*2)%10]; d=domains[(i+p)%10]
        plans.append({'id':f'p{p}-plan-{i+1:03d}','phase':p,'type':'learned_plan_seed','title':f'{name}: {obj} pattern {i+1}','domain':d,'outcome':f'{obj.title()} completed and verified','actor':role,'steps':[f'{v1.title()} the {obj}',f'{v2.title()} the {obj}',f'Confirm completion of the {obj}'],'completionCriteria':[f'The {obj} is available',f'The {obj} is verified'],'source':'built_in_seed','learned':False})
    assert len(action)==len(examples)==len(plans)==100
    knowledge['phases'].append({'phase':p,'name':name,'actionVerbs':action,'builtInExamples':examples,'learnedPlanSeeds':plans,'counts':{'actionVerbs':100,'builtInExamples':100,'learnedPlanSeeds':100,'total':300}})
knowledge['totals']={'phases':10,'actionVerbs':1000,'builtInExamples':1000,'learnedPlanSeeds':1000,'allKnowledge':3000}
(root/'nemu-knowledge-10-phases.json').write_text(json.dumps(knowledge,ensure_ascii=False,indent=2))

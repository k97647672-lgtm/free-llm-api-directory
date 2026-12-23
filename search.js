(function(root,factory){
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else root.DirectorySearch=api;
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 function normalizeSearchText(value){
  return String(value??"").normalize("NFKC").toLocaleLowerCase().replace(/[^\\p{L}\\p{N}]/gu,"");
 }
 function values(value){
  if(Array.isArray(value))return value.flatMap(values);
  return value===null||value===undefined?[]:[String(value)];
 }
 function matchesValues(candidates,query){
  const needle=normalizeSearchText(query);
  if(!needle)return true;
  return values(candidates).some(value=>{
   const candidate=normalizeSearchText(value);
   return candidate.includes(needle);
  });
 }
 function matchesProvider(provider,query){
  if(!normalizeSearchText(query))return true;
  return matchesValues([provider?.name,provider?.id,provider?.aliases],query);
 }
 function matchesModel(model,query){
  if(!normalizeSearchText(query))return true;
  return matchesValues([model?.name,model?.model,model?.id,model?.aliases,model?.modalities],query);
 }
 function buildSuggestions(providers,query,limit=10){
  if(!normalizeSearchText(query)||!Array.isArray(providers))return [];
  const items=[];
  providers.forEach(provider=>{
   const providerName=String(provider?.name||provider?.id||"Unknown provider");
   if(matchesProvider(provider,query))items.push({label:providerName,detail:"Provider",query:providerName});
   (Array.isArray(provider?.models)?provider.models:[]).forEach(model=>{
    if(!matchesModel(model,query))return;
    const label=String(model?.name||model?.model||model?.id||"Unnamed model");
    items.push({label,detail:providerName+(model?.id?" · "+model.id:""),query:label});
   });
   const modalities=new Set();
   (Array.isArray(provider?.models)?provider.models:[]).forEach(model=>{
    values(model?.modalities).forEach(modality=>{
     if(matchesValues([modality],query))modalities.add(modality);
    });
   });
   modalities.forEach(value=>items.push({label:value,detail:"Modality",query:value}));
  });
  const seen=new Set();
  return items.filter(item=>{
   const key=normalizeSearchText(item.label)+"|"+normalizeSearchText(item.detail);
   if(seen.has(key))return false;
   seen.add(key);return true;
  }).sort((a,b)=>a.label.localeCompare(b.label,undefined,{sensitivity:"base"})||a.detail.localeCompare(b.detail,undefined,{sensitivity:"base"})).slice(0,Math.max(0,limit));
 }
 return {normalizeSearchText,matchesProvider,matchesModel,buildSuggestions};
});
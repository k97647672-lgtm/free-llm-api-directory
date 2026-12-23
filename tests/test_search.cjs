"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {normalizeSearchText,matchesProvider,matchesModel,buildSuggestions}=require("../search.js");
const catalogue=[{id:"provider-a",name:"Example AI",models:[
 {name:"Nova 4.2 Instruct",model:"example/nova-4.2-instruct:free",id:"example/nova-4.2-instruct:free",modalities:["text"]},
 {name:"Vision Plus",model:"example/vision-plus",id:"example/vision-plus",aliases:["VP-2026"],modalities:["image","text"]}
]}];
test("normalizes case, spaces and punctuation without fixed model names",()=>{
 assert.equal(normalizeSearchText("  Nova-4.2_Instruct:FREE "), "nova42instructfree");
 assert.equal(matchesModel(catalogue[0].models[0],"NOVA 4.2 INSTRUCT"),true);
});
test("matches model display names, provider model IDs and optional aliases",()=>{
 assert.equal(matchesModel(catalogue[0].models[0],"example/nova-4.2-instruct:free"),true);
 assert.equal(matchesModel(catalogue[0].models[1],"vp 2026"),true);
});
test("matches provider names and IDs from loaded catalogue data",()=>{
 assert.equal(matchesProvider(catalogue[0],"example ai"),true);
 assert.equal(matchesProvider(catalogue[0],"provider-a"),true);
});
test("builds alphabetic suggestions from whatever models are loaded",()=>{
 const suggestions=buildSuggestions(catalogue,"example/",10);
 assert.equal(suggestions.length,3);
 assert.deepEqual(suggestions.map(x=>x.label),["Example AI","Nova 4.2 Instruct","Vision Plus"]);
});
test("matches modalities and handles missing optional model fields",()=>{
 assert.equal(matchesModel({name:"Text only",modalities:["text"]},"TEXT"),true);
 assert.equal(matchesModel({name:"Sparse model"},"sparse"),true);
 assert.equal(matchesModel({name:"Sparse model"},"image"),false);
});
test("empty query matches all catalogue entries and returns no suggestions",()=>{
 assert.equal(matchesModel({name:"Anything"},""),true);
 assert.deepEqual(buildSuggestions(catalogue,""),[]);
});
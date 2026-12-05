'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const m=require('../monetization-v3701.js');
const {forecast}=require('../client/monetization-v3701.js');
const args={users:1000,rewarded:2,interstitial:0,fill:80,rewardCPM:5,interCPM:3};
test('TEST guard: exact non-empty configured environment only',()=>{
 assert.equal(m.testEnvironment('test','test'),true);
 for(const actual of ['',undefined,'prod','test/','TEST'])assert.throws(()=>m.assertTestEnvironment(actual,'test'),/AD_TEST_ONLY/);
 assert.throws(()=>m.assertTestEnvironment('',''),/AD_TEST_ONLY/);
});
test('production disabled; no real revenue or payment, no player advantage',()=>{
 const s=m.publicStatus('prod','test');assert.equal(s.mode,'DISABLED');
 for(const k of ['realAds','providerConfigured','interstitialsEnabled','paymentsEnabled','premiumPurchasesEnabled','cosmeticPurchasesEnabled'])assert.equal(s[k],false);
 assert.equal(s.observedRevenueEUR,0);assert.equal(s.maxSoloLives,5);assert.equal(s.maxMultiLives,5);assert.equal(s.regenMinutes,30);assert.equal(s.rewardDailyCap,null);
 assert.equal(m.publicStatus('test','test').mode,'TEST_SIMULATION');
});
test('all observations explicitly non-billable, no account or receipt',()=>{
 for(const mode of ['solo','multi'])for(const event of ['issued','redeemed'])assert.deepEqual(m.observation(mode,event),{version:'37.01',mode,event,simulation:true,realImpression:false,revenueEUR:0});
 assert.throws(()=>m.observation('multi','impression'));assert.throws(()=>m.observation('x','issued'));
});
test('forecast default: 48000 hypothetical billable impressions, 240 EUR',()=>{assert.equal(forecast(args).rewardImpressions,48000);assert.equal(forecast(args).total,240);});
test('potential interstitials separately forecast, not activated',()=>{const v=forecast({...args,interstitial:1});assert.equal(v.interRevenue,72);assert.equal(v.total,312);});
test('zero players or fill: zero revenue',()=>{assert.equal(forecast({...args,users:0}).total,0);assert.equal(forecast({...args,fill:0}).total,0);});
test('invalid inputs rejected',()=>{for(const patch of [{users:-1},{fill:101},{interstitial:4},{rewardCPM:NaN},{rewarded:Infinity},{users:'1000'}])assert.throws(()=>forecast({...args,...patch}),RangeError);});

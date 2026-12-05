'use strict';
function testEnvironment(actual, expected) {
  return typeof actual === 'string' && typeof expected === 'string' && expected.length > 0 && actual === expected;
}
function assertTestEnvironment(actual, expected) {
  if (!testEnvironment(actual, expected)) throw new Error('AD_TEST_ONLY');
}
function publicStatus(actual, expected) {
  return {version:'37.01', mode:testEnvironment(actual, expected)?'TEST_SIMULATION':'DISABLED',
    realAds:false, providerConfigured:false, interstitialsEnabled:false,
    paymentsEnabled:false, premiumPurchasesEnabled:false, cosmeticPurchasesEnabled:false,
    maxSoloLives:5,maxMultiLives:5,regenMinutes:30,
    rewardDailyCap:null, observedRevenueEUR:0};
}
function observation(mode,event) {
  if (!['solo','multi'].includes(mode) || !['issued','redeemed'].includes(event)) throw new Error('BAD_AD_OBSERVATION');
  // Counts successful protocol responses, not impressions or financial transactions.
  return {version:'37.01',mode,event,simulation:true,realImpression:false,revenueEUR:0};
}
module.exports={testEnvironment,assertTestEnvironment,publicStatus,observation};

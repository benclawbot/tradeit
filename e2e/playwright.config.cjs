const {defineConfig,devices}=require('playwright/test');
module.exports=defineConfig({
  outputDir:require('node:path').join(__dirname,'test-results'),testDir:__dirname,testMatch:'*.spec.cjs',timeout:60000,expect:{timeout:10000},
  retries:0,fullyParallel:false,workers:1,reporter:'list',
  use:{serviceWorkers:'allow',locale:'en-US',trace:'retain-on-failure',screenshot:'only-on-failure'},
  projects:[
    {name:'chromium-desktop',use:{...devices['Desktop Chrome'],viewport:{width:1280,height:800}}},
    {name:'webkit-mobile',use:{...devices['iPhone 13'],defaultBrowserType:'webkit'}},
  ],
});

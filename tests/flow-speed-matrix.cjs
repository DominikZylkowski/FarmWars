const fs=require('node:fs');
const {simulateBalance}=require('./balance-simulation.cjs');
const rows=[];
const profiles={novice:{clickInterval:1000,collectionLimit:1,mistakes:true},regular:{clickInterval:500,collectionLimit:2},experienced:{clickInterval:250,collectionLimit:4}};
const directory='reports/gameplay-rebalance/speed-samples';fs.mkdirSync(directory,{recursive:true});
for(const balanceVersion of [2,3])for(const mapId of ['normal','large','veryLarge','huge','gigantic']){
    for(const gameSpeed of [0.75,1,1.25,1.5,1.75,2,2.25,2.5,2.75,3])for(const [profile,settings]of Object.entries(profiles)){
        const input={balanceVersion,mapId,gameSpeed,profile,seed:1};
        const file=directory+'/'+[balanceVersion,mapId,gameSpeed,profile].join('-')+'.json';
        const row=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{...input,
            ...simulateBalance(1,{...settings,balanceVersion,mapId,gameSpeed,strategy:'mixed',lawnmowerUpgrades:true,collectionInterval:1000,maxRealTimeMs:3600000})};
        rows.push(row);fs.writeFileSync(file,JSON.stringify(row,null,2));
        console.log(balanceVersion,mapId,gameSpeed,profile,row.status,row.end.wave);
    }
}
fs.writeFileSync('reports/gameplay-rebalance/speeds.json',JSON.stringify(rows,null,2));

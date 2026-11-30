const fs = require('node:fs');
const { simulateBalance } = require('./balance-simulation.cjs');
const profiles = {
    novice: { strategy:'mixed',clickInterval:1000,collectionLimit:1,mistakes:true },
    regular: { strategy:'mixed',clickInterval:500,collectionLimit:2 },
    experienced: { strategy:'mixed',clickInterval:250,collectionLimit:4 },
    economy: { strategy:'economy',clickInterval:250,collectionLimit:4 },
    defense: { strategy:'defense',clickInterval:250,collectionLimit:4 },
    upgrade: { strategy:'upgrade',clickInterval:250,collectionLimit:4 },
    swarm: { strategy:'swarm',cannonColumns:4,clickInterval:250,collectionLimit:4 },
    turtle: { strategy:'turtle',clickInterval:250,collectionLimit:4 },
    exploit: { strategy:'exploit',clickInterval:250,collectionLimit:4 }
};
const out='reports/gameplay-rebalance';fs.mkdirSync(out,{recursive:true});
fs.mkdirSync(out+'/samples',{recursive:true});
const rows=fs.existsSync(out+'/matrix.json')?JSON.parse(fs.readFileSync(out+'/matrix.json','utf8')):[];
for(const name of fs.readdirSync(out+'/samples'))rows.push(JSON.parse(fs.readFileSync(out+'/samples/'+name,'utf8')));
const key=row=>[row.balanceVersion,row.gameMode,row.mapId,row.seed,row.profile].join('-');
const completed=new Set(rows.map(key));
for(const balanceVersion of [2,3])for(const gameMode of ['standard','endless']) {
    for(const mapId of gameMode==='standard'?['normal','large','veryLarge','huge','gigantic']:['normal','gigantic']) {
        for(const seed of [1,42,99])for(const [profile,settings]of Object.entries(profiles)) {
            const sample={balanceVersion,gameMode,mapId,seed,profile};
            if(completed.has(key(sample)))continue;
            const result=simulateBalance(seed,{...settings,balanceVersion,gameMode,mapId,
                audit:true,lawnmowerUpgrades:true,collectionInterval:1000,
                maxRealTimeMs:gameMode==='endless'?1800000:3600000});
            rows.push({balanceVersion,gameMode,mapId,seed,profile,...result});
            fs.writeFileSync(out+'/samples/'+key(sample)+'.json',JSON.stringify(rows.at(-1),null,2));
            console.log(balanceVersion,gameMode,mapId,seed,profile,result.status,result.end.wave);
        }
    }
}
fs.writeFileSync(out+'/matrix.json',JSON.stringify([...new Map(rows.map(row=>[key(row),row])).values()],null,2));

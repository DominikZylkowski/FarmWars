const fs=require('node:fs');
const {simulateBalance}=require('./balance-simulation.cjs');
const rows=[];
for(const mapId of ['normal','gigantic'])for(const strategy of ['economy','mixed','swarm']){
    for(const seed of [1,42,99])for(const control of ['noHitsAfter5','afkAfter5']){
        const options=control==='noHitsAfter5'?{clickUntilWave:5}:{stopActionsAfterWave:5};
        const result=simulateBalance(seed,{...options,mapId,strategy,cannonColumns:strategy==='swarm'?4:2,
            collectionLimit:4,collectionInterval:1000,lawnmowerUpgrades:true,audit:true});
        rows.push({mapId,strategy,seed,control,...result});
        console.log(mapId,strategy,seed,control,result.status,result.end.wave);
    }
}
fs.writeFileSync('reports/gameplay-rebalance/controls.json',JSON.stringify(rows,null,2));

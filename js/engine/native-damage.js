// Native damage stages. Hit acceptance, hit count, reactions, and match-end transitions are separate.
(function () {
  'use strict';
  const s16 = (n) => (n << 16) >> 16, s8 = (n) => (n << 24) >> 24;
  function ki1(attacker, victim, record, context = {}) {
    if (!(record instanceof Uint8Array) || record.length !== 32) throw new Error('KI1 damage requires a KI1 hit record');
    const hp = victim.read(0x54, 2);
    if(context.damageDisabled)return Object.freeze({before:hp,after:hp,rawAfter:hp,damage:0});
    let whole = record[1];
    if(victim.read(0)===11 && !victim.read(3))whole+=2;
    let fraction=0;
    if(record[2]) {
      if(context.fraction!==undefined)fraction=context.fraction;
      else {
        if(!Number.isInteger(context.count))throw new Error('KI1 fractional damage requires a deterministic Count sample');
        fraction=(context.count>>>0)%(record[2]<<8);
      }
      if(context.cpuAttacker) {
        const weight=(context.aiSkill||0)*5+6;
        fraction=((Math.imul(fraction,256-weight)+Math.imul(record[2]<<8,weight))>>>0)>>>8;
      }
    }
    // 88009A10: the danger double (+E4) and the comeback scale (+8F / +54) read the victim's opposing fighter
    // (P2 when the victim is P1, else P1), never the actor that made contact: a projectile's +54 holds owner data.
    const foe=context.foe||attacker;
    let damage=(whole<<8)+fraction;damage+=damage>>>2;
    if(foe.read(0xE4)>14)damage*=2;
    if(context.humanDifficulty)damage+=damage>>>(context.dynamicDifficulty<11?2:1);
    const attackerHP=foe.read(0x54,2)+(foe.read(0x8F)?0:0x8000),victimHP=hp+(victim.read(0x8F)?0:0x8000);
    const difference=(victimHP-attackerHP)>>8;
    const comeback=victim.read(0x8F)||difference>=0?Math.max(0xD0,Math.min(0x140,256+difference)):256;
    const scale=context.scale===undefined?attacker.definition.comboScale(attacker.read(0x8D),!!context.humanDifficulty):context.scale;
    damage=Math.imul(Math.imul(comeback,damage)>>16,scale);
    if(context.ultra)victim.write(0x90,4,0);
    else if(!context.healthOnly) {
      const cost=record[0xC]&0x7F;
      if(victim.read(0x91))victim.write(0x92,2,cost);
      else if(!victim.read(0xDD))victim.write(0x92,2,(victim.read(0x8F)&&hp<0x3000?0:victim.read(0x92,2))+(record[0x1C]||cost)*3);
      victim.write(0x91,1,0);victim.write(0x90,1,Math.min(250,victim.read(0x90)+cost));
    }
    if(victim.read(0xDF))damage>>=1;
    const bossActor=context.bossActor||attacker;
    if(bossActor.read(0)===11 && !bossActor.read(3) && victim.read(3))damage-=damage>>2;
    if(context.finisher)damage=0x3000;
    else if(context.ultra)damage=Math.max(0x200,damage);
    else if(hp<(context.cap??s16(victim.read(0xFA,2))))damage>>=2;
    // A shared Ultimate no-KO hold also protects against the other game's hit dialect.
    let remaining=context.noKO?Math.max(0x20,hp-damage):hp-damage;
    // cross-play: a KI1 attacker on CPU KI2 Gargos meets the same 0.5 hp hold as the KI2 damage code (step 9 there)
    if(victim.definition?.game===2&&victim.read(0)===11&&context.bossCpu&&victim.read(0x8F)&&remaining<0x80&&!context.allowBossKO)remaining=0x80;
    victim.write(0x54,2,Math.max(0,remaining));
    return Object.freeze({before:hp,after:Math.max(0,remaining),rawAfter:remaining,damage:hp-Math.max(0,remaining)});
  }
  function ki2(attacker, victim, record, context = {}) {
    if (!(record instanceof Uint8Array) || record.length !== 40) throw new Error('KI2 damage requires a KI2 hit record');
    const hp = victim.read(0x54, 2), cap = context.cap ?? s16(victim.read(0xFA, 2));
    const scale = context.scale === undefined ? attacker.definition.comboScale(Math.max(0, attacker.read(0x8D) + s8(attacker.read(-0x1CC)))) : context.scale;
    let base = Math.max(record[1] << 8, attacker.read(-0x1D7) << 4);
    if (attacker.read(-0x1EC)) base >>>= 2;
    if (context.humanDifficulty) base += base >>> 2;
    const headLine = cap + 0x1E00, head = hp - headLine;
    let scaled, unscaled = 0;
    if (head < 0) scaled = Math.imul(base, scale);
    else if (hp - base >= headLine) scaled = Math.imul(base, 256);
    else { scaled = Math.imul(headLine - (hp - base), scale); unscaled = head; }
    if (context.ultra) victim.write(0x90, 4, 0);
    else if(!context.healthOnly) {
      victim.write(0x92, 2, !victim.read(0x91) && !victim.read(0xDD) ? record[0x1C] * 3 : 0);
      victim.write(0x91, 1, 0);
      if (!(hp <= 0x1FF && victim.read(0x8F) && (record[0xA] & 0x10))) victim.write(0x90, 1, Math.min(250, victim.read(0x90) + (record[0xC] & 0x7F)));
    }
    let damage = (scaled >> 8) + unscaled;
    if (victim.read(0xDF)) damage >>= 1;
    const bossActor = context.bossActor || attacker;
    if (bossActor.read(0) === 11) {
      if (bossActor.read(3)) damage += damage >>> 2;
      else if (victim.read(3)) damage -= damage >> 2;
    }
    victim.write(-0x1A8, 2, victim.read(-0x1A8, 2) + damage);
    const accumulatedDamage = damage;
    let remaining;
    if (context.finisher) { damage = 0x3000; remaining = hp - damage; }
    else if (context.ultra) { damage = Math.max(0x200, damage); remaining = hp - damage; }
    else if (context.damageDisabled) remaining = hp;
    else {
      let workingHP = hp, quartered = damage;
      if (hp >= cap) {
        remaining = hp - damage; quartered = cap - remaining;
        if (quartered > 0) workingHP = cap;
      }
      if (hp < cap || quartered > 0) remaining = workingHP > cap - 0x1800 ? workingHP - Math.max(0x100, quartered >> 2) : workingHP;
    }
    const skipFloors = context.damageDisabled && !context.finisher && !context.ultra;
    if (!skipFloors && victim.read(0) === 11 && (victim.read(3) || context.bossCpu) && victim.read(0x8F) && remaining < 0x80 && !context.allowBossKO) remaining = 0x80;
    if (!skipFloors && context.noKO) remaining = Math.max(0x20, remaining);
    victim.write(0x54, 2, Math.max(0, remaining));
    return Object.freeze({ before: hp, after: Math.max(0, remaining), rawAfter: remaining, damage: hp - Math.max(0, remaining), accumulatedDamage });
  }
  globalThis.KINativeDamage = Object.freeze({ ki1, ki2 });
})();



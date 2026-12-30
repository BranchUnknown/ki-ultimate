// KI (2013) fighters: their controller layout notice, Instinct, throws, breakers and enders, in every language. Keys are the
// English text as it appears on screen (see strings-es.js). A language keeps any entry it already has. Load after the
// other js/data/strings-*.js files and before js/ui/i18n.js.
(function(){'use strict';
const L=globalThis.KILocales||(globalThis.KILocales={});
const LANGS=['es','it','fr','zh-Hans','ja','pt-BR','ru','de','ko','nl'];
// English, then one column a language in the order above
const TABLE=[
['KI (2013) Controls','Controles de KI (2013)','Comandi di KI (2013)','Commandes de KI (2013)','KI（2013）操作方式','KI（2013）の操作','Controles de KI (2013)','Управление KI (2013)','Steuerung aus KI (2013)','KI(2013) 조작','Besturing van KI (2013)'],
['Use the modern controls','Usar los controles modernos','Usa i comandi moderni','Utiliser les commandes modernes','使用现代操作','モダン操作を使う','Usar os controles modernos','Современное управление','Moderne Steuerung verwenden','모던 조작 사용','Moderne besturing gebruiken'],
['Keep my own buttons','Conservar mis botones','Mantieni i miei pulsanti','Garder mes boutons','保留我的按键设置','自分のボタン設定のまま','Manter meus botões','Оставить мои кнопки','Eigene Tastenbelegung behalten','내 버튼 설정 유지','Mijn eigen knoppen houden'],
['KI (2013) fighters need the modern control scheme. It only lasts while you play as one of them.','Los luchadores de KI (2013) necesitan los controles modernos. Solo duran mientras juegues con uno de ellos.','I lottatori di KI (2013) richiedono i comandi moderni. Valgono solo mentre giochi con uno di loro.','Les combattants de KI (2013) demandent les commandes modernes. Elles ne durent que tant que vous jouez l’un d’eux.','KI（2013）的角色需要使用现代操作。仅在你使用这些角色时生效。','KI（2013）のファイターにはモダン操作が必要です。そのファイターを使っている間だけ有効です。','Os lutadores de KI (2013) precisam dos controles modernos. Eles só valem enquanto você joga com um deles.','Бойцам KI (2013) нужно современное управление. Оно действует, только пока вы играете за одного из них.','Kämpfer aus KI (2013) brauchen die moderne Steuerung. Sie gilt nur, solange du einen von ihnen spielst.','KI(2013) 캐릭터에는 모던 조작이 필요합니다. 해당 캐릭터를 플레이하는 동안에만 적용됩니다.','Vechters uit KI (2013) hebben de moderne besturing nodig. Die geldt alleen zolang je met een van hen speelt.'],
['Punches: quick, medium, fierce','Puñetazos: rápido, medio, fuerte','Pugni: rapido, medio, forte','Poings : rapide, moyen, puissant','拳：轻、中、重','パンチ：弱・中・強','Socos: rápido, médio, forte','Удары рукой: быстрый, средний, сильный','Schläge: schnell, mittel, hart','펀치: 약, 중, 강','Stoten: snel, middel, hard'],
['Kicks: quick, medium, fierce','Patadas: rápida, media, fuerte','Calci: rapido, medio, forte','Pieds : rapide, moyen, puissant','脚：轻、中、重','キック：弱・中・強','Chutes: rápido, médio, forte','Удары ногой: быстрый, средний, сильный','Tritte: schnell, mittel, hart','킥: 약, 중, 강','Trappen: snel, middel, hard'],
['All three punches: shadow moves and Ultras','Los tres puñetazos: movimientos sombra y Ultras','Tutti e tre i pugni: mosse ombra e Ultra','Les trois poings : coups d’ombre et Ultras','三个拳键：暗影招式与 Ultra','パンチ3つ同時：シャドウ技とウルトラ','Os três socos: golpes sombrios e Ultras','Все три удара рукой: теневые приёмы и Ultra','Alle drei Schläge: Schattenangriffe und Ultras','펀치 3개 동시: 섀도 기술과 울트라','Alle drie de stoten: schaduwaanvallen en Ultra’s'],
['All three kicks: shadow moves and Ultras','Las tres patadas: movimientos sombra y Ultras','Tutti e tre i calci: mosse ombra e Ultra','Les trois pieds : coups d’ombre et Ultras','三个脚键：暗影招式与 Ultra','キック3つ同時：シャドウ技とウルトラ','Os três chutes: golpes sombrios e Ultras','Все три удара ногой: теневые приёмы и Ultra','Alle drei Tritte: Schattenangriffe und Ultras','킥 3개 동시: 섀도 기술과 울트라','Alle drie de trappen: schaduwaanvallen en Ultra’s'],
['Throw (also escapes a throw)','Agarre (también escapa de un agarre)','Presa (libera anche da una presa)','Projection (permet aussi d’y échapper)','投技（也可拆投）','投げ（投げ抜けも同じ）','Arremesso (também escapa de um)','Бросок (и выход из броска)','Wurf (befreit auch aus einem Wurf)','잡기(잡기 풀기 겸용)','Worp (ontsnapt ook aan een worp)'],
['Counter breaker, or shadow counter while blocking','Contrarruptura, o contraataque sombra al bloquear','Contro-breaker, o contrattacco ombra in parata','Contre-breaker, ou contre d’ombre en garde','反 Breaker，防御时为暗影反击','カウンターブレイカー、ガード中はシャドウカウンター','Contra-breaker, ou contra-ataque sombrio ao defender','Контрбрейкер, а в блоке — теневая контратака','Counter Breaker, beim Blocken Schattenkonter','카운터 브레이커, 가드 중에는 섀도 카운터','Counterbreaker, of schaduwcounter tijdens blokkeren'],
['Instinct mode','Modo Instinto','Modalità Istinto','Mode Instinct','本能模式','インスティンクトモード','Modo Instinto','Режим инстинкта','Instinktmodus','인스팅트 모드','Instinctmodus'],
['Combo breakers: down quick, sideways medium, up fierce','Combo breakers: abajo rápido, a los lados medio, arriba fuerte','Combo breaker: giù rapido, di lato medio, su forte','Combo breakers : bas rapide, côtés moyen, haut puissant','Combo Breaker：下为轻，左右为中，上为重','コンボブレイカー：下で弱、左右で中、上で強','Combo breakers: baixo rápido, lados médio, cima forte','Комбобрейкеры: вниз — быстрый, вбок — средний, вверх — сильный','Combo Breaker: unten schnell, seitlich mittel, oben hart','콤보 브레이커: 아래 약, 좌우 중, 위 강','Combo breakers: omlaag snel, opzij middel, omhoog hard'],
['Instinct','Instinto','Istinto','Instinct','本能','インスティンクト','Instinto','Инстинкт','Instinkt','인스팅트','Instinct'],
['Counter Hit','Golpe de contra','Colpo d’incontro','Coup en contre','打康','カウンターヒット','Contra-golpe','Встречный удар','Konter','카운터 히트','Tegentreffer'],
['Counter Breaker','Contrarruptura','Contro-breaker','Contre-breaker','反 Breaker','カウンターブレイカー','Contra-breaker','Контрбрейкер','Counter Breaker','카운터 브레이커','Counterbreaker'],
['Throw Escape','Escape de agarre','Fuga dalla presa','Projection évitée','拆投','投げ抜け','Fuga do arremesso','Выход из броска','Wurf abgewehrt','잡기 풀기','Worp ontsnapt'],
['Shadow Counter','Contraataque sombra','Contrattacco ombra','Contre d’ombre','暗影反击','シャドウカウンター','Contra-ataque sombrio','Теневая контратака','Schattenkonter','섀도 카운터','Schaduwcounter'],
['Wall Splat','Contra la pared','Schianto al muro','Écrasé au mur','撞墙','壁張り付き','Contra a parede','Об стену','Wandaufprall','벽 충돌','Muurklap'],
['Combat Tools','Recursos de combate','Strumenti di combattimento','Outils de combat','战斗技巧','バトルアクション','Recursos de combate','Боевые приёмы','Kampfmittel','전투 기술','Gevechtsmiddelen'],
['Surge Moves','Movimientos de oleada','Mosse Surge','Coups de surcharge','涌动招式','サージ技','Golpes de surto','Приёмы всплеска','Surge-Angriffe','서지 기술','Surge-aanvallen'],
['Game they come from','Juego del que viene','Gioco di provenienza','Jeu d’origine','出自哪款游戏','登場した作品','Jogo de origem','Из какой игры','Herkunftsspiel','출신 게임','Spel van herkomst'],
];
const LEVEL=['Final nivel $1','Chiusura livello $1','Finition niveau $1','终结技等级 $1','エンダー レベル$1','Finalização nível $1','Добивание, уровень $1','Ender Stufe $1','엔더 레벨 $1','Afsluiter niveau $1'];
LANGS.forEach((lang,column)=>{
 const es=lang==='es',home=es?globalThis.KIStringsES||(globalThis.KIStringsES={}):(L[lang]||(L[lang]={strings:{},patterns:[]})).strings||(L[lang].strings={});
 const have=new Set(Object.keys(home).map(key=>key.toLowerCase()));
 for(const row of TABLE)if(!have.has(row[0].toLowerCase()))home[row[0]]=row[column+1];
 const level=[/^Ender Level (\d)$/i,LEVEL[column]];
 if(es)globalThis.KIStringsESPatterns=[level,...(globalThis.KIStringsESPatterns||[])];else L[lang].patterns=[level,...(L[lang].patterns||[])];
});
})();

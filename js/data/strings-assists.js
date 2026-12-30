// "Assists on: <names>", shown to both players and anyone watching an online match (js/netplay/versus.js paintScore), in
// every language. Load after the other js/data/strings-*.js files, before js/ui/i18n.js.
(function(){'use strict';
const T={es:'Ayudas activadas: $1',it:'Aiuti attivi: $1',fr:'Aides activées : $1','zh-Hans':'已开启辅助：$1',ja:'アシスト使用中：$1','pt-BR':'Assistências ativas: $1',
ru:'Помощь включена: $1',de:'Hilfen an: $1',ko:'보조 사용 중: $1',nl:'Hulp aan: $1'};
const L=globalThis.KILocales||(globalThis.KILocales={});
for(const lang in T){
 const pattern=[/^Assists on: (.+)$/,T[lang]];
 if(lang==='es'){globalThis.KIStringsESPatterns=[pattern,...globalThis.KIStringsESPatterns||[]];continue;}
 const h=L[lang]||(L[lang]={strings:{},patterns:[]});h.patterns=[pattern,...h.patterns||[]];
}
})();

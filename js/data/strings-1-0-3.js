// 1.0.3 translations for accessibility and Training options.
// Columns: es, it, fr, zh-Hans, ja, pt-BR, ru, de, ko. A language keeps any entry it already has.
(function(){'use strict';
const LANGS=['es','it','fr','zh-Hans','ja','pt-BR','ru','de','ko'];
const S={
'Opponent Jump Cue':['Aviso de salto rival','Segnale salto avversario','Signal de saut adverse','对手跳跃提示','相手のジャンプ音','Aviso de salto do adversário','Сигнал прыжка соперника','Gegnersprung-Signal','상대 점프 신호'],
'Projectile Cue':['Aviso de proyectil','Segnale proiettile','Signal de projectile','飞行道具提示','飛び道具の音','Aviso de projétil','Сигнал снаряда','Projektilsignal','투사체 신호'],
'Corner Cue':['Aviso de esquina','Segnale angolo','Signal de coin','墙角提示','壁際の音','Aviso de canto','Сигнал угла','Ecksignal','구석 신호'],
'Ring-Out Edge Cue':['Aviso de borde de caída','Segnale bordo ring-out','Signal de bord du ring','出界边缘提示','リングアウト境界の音','Aviso de borda do ringue','Сигнал края арены','Ring-Out-Kantensignal','링아웃 경계 신호'],
"Fighter Silhouettes":["Siluetas de luchadores","Sagome dei lottatori","Silhouettes des combattants","斗士剪影","ファイターのシルエット","Silhuetas dos lutadores","Силуэты бойцов","Kämpfersilhouetten","격투가 실루엣"],
"Player 1 Silhouette":["Silueta del jugador 1","Sagoma giocatore 1","Silhouette du joueur 1","玩家 1 剪影","プレイヤー1のシルエット","Silhueta do jogador 1","Силуэт игрока 1","Silhouette Spieler 1","플레이어 1 실루엣"],
"Player 2 Silhouette":["Silueta del jugador 2","Sagoma giocatore 2","Silhouette du joueur 2","玩家 2 剪影","プレイヤー2のシルエット","Silhueta do jogador 2","Силуэт игрока 2","Silhouette Spieler 2","플레이어 2 실루엣"],
"Opponent Proximity":["Proximidad del rival","Distanza avversario","Proximité de l’adversaire","对手距离提示","相手との距離","Proximidade do adversário","Дистанция до соперника","Gegnernähe","상대 거리"],
"Simplified Specials":["Especiales simplificados","Speciali semplificate","Coups spéciaux simplifiés","简化必杀技","簡単必殺技","Especiais simplificados","Упрощённые спецприёмы","Vereinfachte Spezialangriffe","간편 필살기"],
"Cyan":["Cian","Ciano","Cyan","青色","シアン","Ciano","Голубой","Cyan","청록색"],
"Yellow":["Amarillo","Giallo","Jaune","黄色","黄色","Amarelo","Жёлтый","Gelb","노란색"],
"White":["Blanco","Bianco","Blanc","白色","白","Branco","Белый","Weiß","흰색"],
"Pink":["Rosa","Rosa","Rose","粉色","ピンク","Rosa","Розовый","Rosa","분홍색"],
"Green":["Verde","Verde","Vert","绿色","緑","Verde","Зелёный","Grün","초록색"],
"Solid fighter colors on a black stage in Ultimate fights and Training.":["Luchadores de colores sólidos sobre fondo negro en combates Ultimate y entrenamiento.","Lottatori a tinta unita su fondo nero negli incontri Ultimate e in allenamento.","Combattants de couleur unie sur fond noir dans les combats Ultimate et en entraînement.","在终极对战和训练中，以纯色剪影在黑色背景上显示斗士。","Ultimate対戦とトレーニングで、黒い背景に単色のファイターを表示します。","Lutadores em cores sólidas sobre fundo preto nas lutas Ultimate e no treino.","Одноцветные бойцы на чёрном фоне в боях Ultimate и тренировке.","Einfarbige Kämpfer vor schwarzem Hintergrund in Ultimate-Kämpfen und im Training.","얼티밋 대전과 훈련에서 검은 배경에 단색 격투가를 표시합니다."],
"A stereo tone pulses faster and higher as the opponent approaches in Ultimate fights and Training.":["El tono estéreo se vuelve más rápido y agudo al acercarse el rival en combates Ultimate y entrenamiento.","Il tono stereo diventa più rapido e acuto quando l’avversario si avvicina negli incontri Ultimate e in allenamento.","Le son stéréo devient plus rapide et aigu quand l’adversaire approche, en combat Ultimate et en entraînement.","在终极对战和训练中，对手越近，立体声提示音越快、音调越高。","Ultimate対戦とトレーニングでは、相手が近づくとステレオ音が速く高くなります。","O tom estéreo fica mais rápido e agudo quando o adversário se aproxima nas lutas Ultimate e no treino.","Стереосигнал становится чаще и выше при приближении соперника в боях Ultimate и тренировке.","In Ultimate-Kämpfen und im Training wird der Stereoton bei Annäherung schneller und höher.","얼티밋 대전과 훈련에서 상대가 다가오면 스테레오 신호가 더 빠르고 높아집니다."],
"Press the Taunt binding with or without a direction for specials in offline Ultimate fights and Training.":["Pulsa el botón de provocación con o sin dirección para hacer especiales en combates Ultimate sin conexión y entrenamiento.","Premi il tasto di provocazione, con o senza una direzione, per le mosse speciali negli incontri Ultimate offline e in allenamento.","Appuyez sur Provocation avec ou sans direction pour les coups spéciaux en combat Ultimate hors ligne et en entraînement.","在离线终极对战和训练中，按嘲讽键（可配合方向键）释放必杀技。","オフラインのUltimate対戦とトレーニングでは、挑発ボタン単体か方向入力との組み合わせで必殺技が出ます。","Pressione o botão de provocação com ou sem direção para usar especiais nas lutas Ultimate offline e no treino.","В боях Ultimate без сети и в тренировке нажимайте кнопку насмешки с направлением или без него для спецприёмов.","Drücke in Offline-Ultimate-Kämpfen und im Training die Provokationstaste mit oder ohne Richtung für Spezialangriffe.","오프라인 얼티밋 대전과 훈련에서 도발 버튼을 단독으로 누르거나 방향과 함께 눌러 필살기를 사용합니다."],
'Refill Meter After Combo':['Recargar medidor tras el combo','Ricarica barra dopo la combo','Recharger la jauge après le combo','连段后补满能量槽','コンボ後にゲージ回復','Recarregar medidor após o combo','Восстанавливать шкалу после комбо','Leiste nach der Kombo auffüllen','콤보 후 게이지 회복'],
'Your meter fills up again once a combo is over, so each combo still has to fit in one bar, like Killer Instinct (2013) training.':[
 'Tu medidor se vuelve a llenar cuando termina un combo, así que cada combo tiene que caber en una sola barra, como en el entrenamiento de Killer Instinct (2013).',
 'La barra si riempie di nuovo quando una combo finisce, quindi ogni combo deve comunque stare in una sola barra, come nell’allenamento di Killer Instinct (2013).',
 'Ta jauge se remplit à nouveau à la fin d’un combo : chaque combo doit donc tenir dans une seule barre, comme dans l’entraînement de Killer Instinct (2013).',
 '连段结束后能量槽会重新补满，所以每套连段仍须在一条能量槽内完成，就像《杀手本能》(2013) 的训练模式。',
 'コンボが終わるとゲージが再び満タンになります。各コンボはゲージ1本分に収める必要があります。Killer Instinct (2013) のトレーニングと同じです。',
 'Seu medidor enche de novo quando um combo termina, então cada combo ainda precisa caber em uma barra, como no treino de Killer Instinct (2013).',
 'Шкала снова заполняется после окончания комбо, поэтому каждое комбо должно укладываться в одну шкалу — как в тренировке Killer Instinct (2013).',
 'Deine Leiste füllt sich wieder, sobald eine Kombo vorbei ist. Jede Kombo muss also mit einer Leiste auskommen, wie im Training von Killer Instinct (2013).',
 '콤보가 끝나면 게이지가 다시 가득 찹니다. 그래서 각 콤보는 게이지 한 줄 안에서 끝내야 합니다. Killer Instinct (2013)의 트레이닝과 같습니다.'],
};
LANGS.forEach((lang,i)=>{
 const target=lang==='es'?(globalThis.KIStringsES||(globalThis.KIStringsES={})):globalThis.KILocales?.[lang]?.strings;if(!target)return;
 const have=new Set(Object.keys(target).map(k=>k.toLowerCase()));
 for(const [k,list] of Object.entries(S))if(list[i]&&!have.has(k.toLowerCase())){target[k]=list[i];have.add(k.toLowerCase());}
});
})();

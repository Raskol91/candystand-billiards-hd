import { L } from '../js/lingo.js';
import { rememberDifficulty } from './js/ai-difficulty.js';

const helpDialog = document.getElementById('help-dialog');
const restartDialog = document.getElementById('restart-dialog');
const fullscreenButton = document.getElementById('fullscreen');
const notice = document.getElementById('notice');
let noticeTimeout;

function attachDifficultyControl() {
  const app = window.billiards;
  const select = document.getElementById('difficulty');
  const hint = document.getElementById('difficulty-hint');
  app.updateDifficultyControl = () => {
    const director = app.director;
    const inactive = director.G.gametype === '#contest' || L.getAt(director.G.playertype, 2) === '#human';
    const message = inactive ? 'Not used in this mode' : director.difficultyLocked ? 'New game to change' : 'Choose before playing';
    const disabled=director.difficultyLocked || inactive;
    if(select.value!==director.difficulty) select.value = director.difficulty;
    if(select.disabled!==disabled) select.disabled = disabled;
    if(select.title!==message) select.title = message;
    if (hint.textContent !== message) hint.textContent = message;
  };
  select.addEventListener('change', () => {
    resetInput();
    if (app.director.setDifficulty(select.value)) rememberDifficulty(app.director.difficulty);
    app.updateDifficultyControl();
  });
  app.updateDifficultyControl();
}

window.addEventListener('billiards-ready', attachDifficultyControl, { once: true });
if (window.billiards?.director) attachDifficultyControl();

function resetInput() {
  window.billiards?.input.reset();
  const director = window.billiards?.director;
  if (director) {
    director.controlDown = false;
    if (director.mode === '#pull' && L.getAt(director.G.playertype, director.player) === '#human') {
      director.G.mode = '#pointer';
      director.G.aimforce = 0;
    }
  }
}

function showDialog(dialog) {
  resetInput();
  dialog.showModal();
}

document.getElementById('help').addEventListener('click', () => showDialog(helpDialog));
document.getElementById('restart').addEventListener('click', () => showDialog(restartDialog));
document.getElementById('confirm-restart').addEventListener('click', () => location.reload());
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('close', resetInput);
}

fullscreenButton.addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    notice.textContent = 'Press F11 to use your browser’s fullscreen mode.';
    notice.hidden = false;
    clearTimeout(noticeTimeout);
    noticeTimeout = setTimeout(() => { notice.hidden = true; }, 5000);
  }
});
document.addEventListener('fullscreenchange', () => {
  fullscreenButton.textContent = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen ⛶';
});
window.addEventListener('blur', () => {
  resetInput();
  if (window.billiards) window.billiards.paused = true;
});
window.addEventListener('focus', () => {
  if (window.billiards) window.billiards.paused = false;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) resetInput();
  if (window.billiards) window.billiards.paused = document.hidden;
});

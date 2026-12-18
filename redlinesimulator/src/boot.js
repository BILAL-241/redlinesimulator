'use strict';
/* ============================================================
   BOOT: load car models, wire UI, start the game, handle first-run errors
   ============================================================ */
(function () {
  function start() {
    Account.gate().then(function () { try {
      UI.init();
      if (TEST_GARAGE) {
        document.body.classList.add('test-garage');
        for (const id of ['m-login','m-mp','m-mp-cfg','acct-bar']) showEl(id,false);
      } else { Net.init(); Net.bindUI(); LiveSessions.bind(); }
      if (!Game.init()) { UI.loading(false); return; }
      UI.loading(false);
    } catch (e) {
      if (window.console) console.error(e);
      UI.loading(false); showFatal('Startup failed: ' + e.message);
    }
    }); // players log in first, so the save is loaded before the menu is drawn
  }
  function go() { if (window.CLEARED_MODELS_ONLY) start(); else CarModels.load().then(start, start); } // cars are needed before the garage is drawn
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
})();

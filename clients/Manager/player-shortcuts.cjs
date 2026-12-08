const playerShortcuts = Object.freeze({
  quit: 'Control+Alt+Q',
  reload: 'Control+Alt+R',
  fullscreen: 'F11',
});

function playerShortcutHelpText(platform) {
  const modifier = platform === 'darwin' ? 'Ctrl+Option (Alt)' : 'Ctrl+Alt';
  return `F11 pour basculer le plein écran, ${modifier}+R pour recharger, ${modifier}+Q pour quitter.`;
}

module.exports = { playerShortcuts, playerShortcutHelpText };

'use strict';

const os = require('node:os');
const path = require('node:path');

function containsLocalPath(text, { homeDir = os.homedir(), username = os.userInfo().username } = {}) {
  const fixedPaths = ['/Users/', '/home/', 'C:\\'];
  if (fixedPaths.some(value => text.includes(value))) return true;
  if (/\\\\(?!x00-)[A-Za-z0-9._-]+\\[A-Za-z0-9._$ -]+(?:\\|$)/.test(text)) return true;
  if (homeDir && text.includes(homeDir)) return true;

  if (username) {
    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`[/\\\\]${escaped}(?:[/\\\\]|$)`).test(text)) return true;
  }

  const moduleComments = text.match(/^\/\/ .*$/gm) || [];
  return moduleComments.some(line => {
    const target = line.slice(3);
    return line.startsWith('// ../') || path.isAbsolute(target) || /^[A-Za-z]:[\\/]/.test(target) || /^\\\\/.test(target);
  });
}

module.exports = { containsLocalPath };

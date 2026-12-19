// The About dialog. There is no build step to stamp a version into the page, so
// the version is looked up: the latest commit on the main branch, which is what
// the site is published from.

const REPO = 'metajungle/historyline';

async function latestCommit() {
  const response = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, {
    headers: { Accept: 'application/vnd.github.sha' }, // just the hash, as text
  });
  const hash = (await response.text()).trim();
  if (!response.ok || !/^[0-9a-f]{40}$/.test(hash)) throw new Error('No version');
  return hash;
}

export function createAbout(dialog) {
  const version = dialog.querySelector('#about-version');
  let loaded = false;

  async function showVersion() {
    version.textContent = 'Version …';
    try {
      const hash = await latestCommit();
      const link = Object.assign(document.createElement('a'), {
        href: `https://github.com/${REPO}/commit/${hash}`,
        textContent: hash.slice(0, 7), target: '_blank', rel: 'noopener',
      });
      version.replaceChildren('Version ', link);
      loaded = true;
    } catch {
      version.textContent = 'The version couldn’t be looked up right now.';
    }
  }

  return {
    show() {
      dialog.showModal();
      if (!loaded) showVersion();
    },
  };
}

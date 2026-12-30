export const prerender = false;
export const ssr = false;

export async function load({ fetch }: { fetch: any }) {
  try {
    const [resBoards, resMeta] = await Promise.all([
      fetch('/data/boards.json'),
      fetch('/data/build-meta.json').catch(() => null)
    ]);
    if (!resBoards.ok) throw new Error(`boards.json: ${resBoards.status}`);
    const boards = await resBoards.json();
    if (!Array.isArray(boards)) throw new Error('boards.json is not a list');
    const buildMeta = resMeta && resMeta.ok ? await resMeta.json() : null;
    return { boards, buildMeta, loadFailed: false };
  } catch (error) {
    console.error('Could not load the board data', error);
    return { boards: [], buildMeta: null, loadFailed: true };
  }
}

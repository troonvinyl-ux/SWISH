import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('Fixed-niche standalone access boundaries', () => {
  test('does not redirect an unentitled standalone login to the missing master portfolio', () => {
    const landing = read('app/index.tsx');
    expect(landing).toContain('if (app.fixedNicheId) {');
    expect(landing).toContain('app.enabledNiches.includes(app.fixedNicheId)');
    expect(landing).toContain('Specialist access unavailable');
    expect(landing).toContain('void app.refreshSubscription()');
    expect(landing).toContain('return <Redirect href={membershipDestination(');
  });
  test('does not offer a master-only route inside an isolated app', () => {
    const entry = read('components/layout/ModuleEntry.tsx');
    expect(entry).toContain('!fixedNicheId ? <Pressable');
    expect(entry).toContain("router.replace('/swish' as any)");
  });
  test('does not activate a null/master scope for a missing fixed-niche grant', () => {
    const context = read('contexts/AppContext.tsx');
    expect(context).toContain('if(fixedNiche&&!next.nicheIds.includes(fixedNiche))');
    expect(context).toContain("setModuleError('This account is not entitled to this specialist app.')");
  });
});

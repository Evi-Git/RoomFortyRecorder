// Reads the spell cache (filled after a render) through useSpell, so the
// React Compiler must not memoize here (see .claude/rules/renderer.md).
'use no memo';

import { useSpell } from '../logs/SpellIcon';
import { ipc } from './api';

// Only rows without a name subscribe to the spell cache.
const LookedUpSpell = ({ spellId }: { spellId: number }) => {
  const looked = useSpell(spellId);
  return (
    <button
      type="button"
      className="underline decoration-dotted"
      title="Nobody cast this spell in the pull. Open it on Wowhead."
      onClick={() =>
        ipc.sendMessage('openURL', [`https://www.wowhead.com/spell=${spellId}`])
      }
    >
      {looked?.name || `Spell ${spellId}`}
    </button>
  );
};

/**
 * A Cooldown plan spell's name. The log only names spells someone cast, so a
 * spell nobody cast (a missed assignment) takes its name from the guild
 * server's spell cache instead, and links to Wowhead.
 */
const PlanSpellName = ({
  spellId,
  spellName,
}: {
  spellId: number;
  spellName: string | null;
}) => (spellName ? <>{spellName}</> : <LookedUpSpell spellId={spellId} />);

export default PlanSpellName;

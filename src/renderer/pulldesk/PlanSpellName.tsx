// Reads the spell cache (filled after a render) through useSpell, so the
// React Compiler must not memoize here (see CLAUDE.md).
'use no memo';

import { useSpell } from '../logs/SpellIcon';
import { ipc } from './api';

/**
 * A Cooldown plan spell's name. The log only names spells someone cast, so a
 * spell nobody cast (a missed assignment) takes its name from the guild
 * server's spell cache instead, and links to Wowhead either way.
 */
const PlanSpellName = ({
  spellId,
  spellName,
}: {
  spellId: number;
  spellName: string | null;
}) => {
  const looked = useSpell(spellName ? 0 : spellId);
  if (spellName) return <>{spellName}</>;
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

export default PlanSpellName;

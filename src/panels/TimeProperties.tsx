import { ArrowDown, ArrowUp, CornerDownRight, CornerLeftUp, Plus, Trash2, X } from 'lucide-react';
import type { BoardOp } from '../lib/board/ops';
import type { TimeOp } from '../lib/time/ops';
import {
  ACTORS,
  ACTORS_LABEL,
  END_BYS,
  END_KINDS,
  END_KIND_LABEL,
  END_LABEL,
  OUTCOMES,
  OUTCOME_LABEL,
  findStage,
  type Actors,
  type EndBy,
  type EndKind,
  type OutcomeKind,
  type Stage,
} from '../lib/time/model';
import { Check, CountField, Field, IdField, TextField } from '../components/fields';
import { Segmented, Select } from '../components/ui';
import { usePanel } from './context';
import { Act, Actions, idProblemLocal, RulesAct } from './parts';

/** The properties of a stage, a game-end condition, and the shuffle setting of nodes and node types. */

const ACTORS_HINT: Record<Actors, string> = {
  rotation: 'Each seat in turn, from the first seat.',
  dynamic: 'Each seat in turn, in an order that can change from run to run.',
  simultaneous: 'Every seat acts at once; the stage waits until all are done.',
  automatic: 'No one acts. What happens in it comes with rules (Stage 5); until then a playtest notes it and goes on.',
  above: 'The seat whose turn it is in the stage this one is inside.',
};

const END_HINT: Record<EndBy, string> = {
  actions: 'A seat’s turn ends after this many actions.',
  choice: 'A seat’s turn lasts until it presses End turn.',
  passed: 'Seats take turns until every seat has passed. A seat that passes is out of the stage until it runs again.',
  empty: 'A seat’s turn ends when the node runs out. In a per-seat zone, each seat’s own copy.',
};

const selectClass = 'h-9 rounded-lg py-0 text-[0.875rem]';

function SmallButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className="flex size-6 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-ink disabled:opacity-30">
      {children}
    </button>
  );
}

function StageLink({ id, name }: { id: string; name: string }) {
  const { dispatch } = usePanel();
  return (
    <button type="button" className="text-[0.875rem] text-navy underline decoration-line underline-offset-2 hover:decoration-accent" title={id} onClick={() => dispatch({ type: 'select', selection: { kind: 'stage', id } })}>
      {name}
    </button>
  );
}

/** A choice of node, optionally only nodes in per-seat zones. */
function NodeSelect({ value, onChange, label, perSeatOnly, none = 'Choose a node…' }: { value: string | null; onChange: (v: string | null) => void; label: string; perSeatOnly?: boolean; none?: string }) {
  const { view } = usePanel();
  const nodes = (view.things?.nodes ?? []).filter((n) => !perSeatOnly || n.perSeat);
  const zones = [...new Set(nodes.map((n) => n.zone))];
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={selectClass}>
      <option value="">{none}</option>
      {value && !nodes.some((n) => n.id === value) && <option value={value}>{value} (not a node here)</option>}
      {zones.map((z) => (
        <optgroup key={z} label={z}>
          {nodes
            .filter((n) => n.zone === z)
            .map((n) => (
              <option key={n.id} value={n.id}>
                {n.label}
              </option>
            ))}
        </optgroup>
      ))}
    </Select>
  );
}

function ResourceSelect({ value, onChange, label, none = 'Choose a resource…' }: { value: string | null; onChange: (v: string | null) => void; label: string; none?: string }) {
  const { view } = usePanel();
  const list = view.things?.resources ?? [];
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={selectClass}>
      <option value="">{none}</option>
      {list.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name}
        </option>
      ))}
    </Select>
  );
}

function StageSelect({ value, onChange, label, none }: { value: string | null; onChange: (v: string | null) => void; label: string; none: string }) {
  const { view } = usePanel();
  return (
    <Select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={selectClass}>
      <option value="">{none}</option>
      {view.time!.list.map((s) => (
        <option key={s.id} value={s.id}>
          {'  '.repeat(s.depth)}
          {s.name}
        </option>
      ))}
    </Select>
  );
}

/** A number typed in full; an empty field is allowed only where `empty` names what it means. */
function NumberInput({ value, onCommit, label, empty, whole, min }: { value: number | null; onCommit: (v: number | null) => void; label: string; empty?: string; whole?: boolean; min?: number }) {
  return (
    <input
      key={String(value)}
      aria-label={label}
      defaultValue={value === null ? '' : String(value)}
      placeholder={empty}
      inputMode={whole ? 'numeric' : 'decimal'}
      className="h-9 w-full rounded-lg border border-line bg-raised px-2.5 font-mono text-[0.8125rem] outline-none focus:border-navy focus:bg-surface"
      onBlur={(e) => {
        const text = e.target.value.trim();
        const shown = value === null ? '' : String(value);
        if (text === shown) return;
        if (text === '' && empty !== undefined) return onCommit(null);
        const n = Number(text);
        if (text === '' || !Number.isFinite(n) || (whole && !Number.isInteger(n)) || (min !== undefined && n < min)) {
          e.target.value = shown;
          return;
        }
        onCommit(n);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          (e.target as HTMLInputElement).value = value === null ? '' : String(value);
          e.stopPropagation();
        }
      }}
    />
  );
}

// ---------------------------------------------------------------------------------
// Stages

type StagePatch = Omit<Extract<TimeOp, { op: 'set-stage' }>, 'op' | 'id'>;

export function StageDetail({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const time = view.time!;
  const stage = findStage(time.stages, id);
  const at = time.list.find((x) => x.id === id);
  if (!stage || !at) return <p className="text-sm text-muted">That is no longer in the project.</p>;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const set = (p: StagePatch) => op({ op: 'set-stage', id, ...p });
  const parent = at.parent ? findStage(time.stages, at.parent)! : null;
  const grand = parent ? (time.list.find((x) => x.id === parent.id)?.parent ?? null) : null;
  const siblings = parent ? parent.stages : time.stages;
  const i = siblings.findIndex((s) => s.id === id);
  const leaf = stage.stages.length === 0;
  const acts = stage.actors !== 'automatic';
  const top = parent === null;
  const kept = time.kept;
  const runsHint = top ? 'How many times it runs, one after another, when the stages at the top have their go.' : `How many times it runs each time ${parent!.name} runs (for each seat, when ${parent!.name} goes round the seats).`;

  return (
    <>
      <h3 className="text-lg">Stage</h3>
      {kept && <p className="text-[0.8125rem] text-accent">stages.json could not be read, so it is kept as it is. Mend or remove it, then open the project again to change the stages.</p>}
      <Field label="Name">
        <TextField label="Stage name" value={stage.name} onCommit={(name) => set({ name })} />
      </Field>
      <Field label="ID">
        <IdField id={stage.id} onRename={(to) => op({ op: 'rename', from: stage.id, to })} problem={(to) => idProblemLocal(stage.id, to)} />
      </Field>
      <Field label="Inside">{parent ? <StageLink id={parent.id} name={parent.name} /> : 'Nothing: it is at the top'}</Field>

      <Field label="Who acts" hint={leaf ? ACTORS_HINT[stage.actors] : stage.actors === 'automatic' ? 'No seat goes through the stages inside it; any of them that take the seat above have none.' : `The stages inside it run through once for each seat, one seat after another${stage.actors === 'simultaneous' ? ' (only a stage with no stages inside lets every seat act at once)' : ''}. Inside, the seat of the stage above is that seat.`}>
        <Select aria-label="Who acts" value={stage.actors} onChange={(e) => set({ actors: e.target.value as Actors })} className={selectClass}>
          {ACTORS.filter((a) => !(top && a === 'above')).map((a) => (
            <option key={a} value={a}>
              {ACTORS_LABEL[a]}
            </option>
          ))}
        </Select>
      </Field>

      {stage.actors === 'dynamic' && <DynamicOrder stage={stage} set={set} />}

      {stage.actors === 'simultaneous' && leaf && (
        <Field label="Secret" hint="Each seat’s changes stay hidden from the others, and take effect together when every seat is done.">
          <Check checked={stage.secret} onChange={(secret) => set({ secret })}>
            Hidden until every seat is done
          </Check>
        </Field>
      )}

      <Field label="Runs" hint={runsHint}>
        <div className="flex items-center gap-2">
          <Segmented<'times' | 'until'>
            size="sm"
            value={stage.runs === null ? 'until' : 'times'}
            onChange={(v) => set({ runs: v === 'until' ? null : 1 })}
            options={[
              { value: 'times', label: 'A number of times' },
              { value: 'until', label: 'Until the game ends' },
            ]}
          />
          {stage.runs !== null && <CountField label="Times it runs" value={stage.runs} min={1} max={9999} className="w-16" onCommit={(runs) => set({ runs })} />}
        </div>
      </Field>

      {leaf && acts && <StageEndField stage={stage} set={set} />}
      {!leaf && <Field label="Ends">When the last stage inside it ends.</Field>}

      {leaf && acts && !(stage.actors === 'simultaneous' && stage.secret) && (
        <Field label="Responses" hint="Each action waits while every other seat in turn responds or passes; responses take effect first. What no longer fits is skipped and noted in the log.">
          <Check checked={stage.responses} onChange={(responses) => set({ responses })}>
            Actions open a response window
          </Check>
        </Field>
      )}

      {!leaf && (
        <Field label="Stages inside, in order">
          <ul className="space-y-0.5">
            {stage.stages.map((s) => (
              <li key={s.id}>
                <StageLink id={s.id} name={s.name} />
              </li>
            ))}
          </ul>
        </Field>
      )}

      <Actions>
        <RulesAct id={id} />
        <Act onClick={() => op({ op: 'add-stage', parent: id })} title="A stage inside it, which takes this stage’s seat">
          <Plus className="size-3.5" /> Add a stage inside
        </Act>
        {i > 0 && (
          <Act onClick={() => op({ op: 'move-stage', id, parent: at.parent, index: i - 1 })} title={`Runs before ${siblings[i - 1].name}`}>
            <ArrowUp className="size-3.5" /> Earlier
          </Act>
        )}
        {i < siblings.length - 1 && (
          <Act onClick={() => op({ op: 'move-stage', id, parent: at.parent, index: i + 1 })} title={`Runs after ${siblings[i + 1].name}`}>
            <ArrowDown className="size-3.5" /> Later
          </Act>
        )}
        {i > 0 && (
          <Act onClick={() => op({ op: 'move-stage', id, parent: siblings[i - 1].id, index: siblings[i - 1].stages.length })} title={`Becomes the last stage inside ${siblings[i - 1].name}`}>
            <CornerDownRight className="size-3.5" /> Into {siblings[i - 1].name}
          </Act>
        )}
        {parent && (
          <Act
            onClick={() => {
              const outer = grand ? findStage(time.stages, grand)!.stages : time.stages;
              op({ op: 'move-stage', id, parent: grand, index: outer.findIndex((s) => s.id === parent.id) + 1 });
            }}
            title={`Runs after ${parent.name} instead of inside it`}
          >
            <CornerLeftUp className="size-3.5" /> Out of {parent.name}
          </Act>
        )}
        <Act danger onClick={() => op({ op: 'delete-stage', id })}>
          <Trash2 className="size-3.5" /> Delete{leaf ? '' : ' with the stages inside'}
        </Act>
      </Actions>
    </>
  );
}

function DynamicOrder({ stage, set }: { stage: Stage; set: (p: StagePatch) => void }) {
  const { view } = usePanel();
  const things = view.things;
  const label = (n: string) => things?.nodes.find((x) => x.id === n)?.label ?? n;
  return (
    <>
      <Field
        label="Order"
        hint={
          stage.order === 'rotate'
            ? 'The first seat moves on by one each time the stage runs.'
            : stage.order === 'rules'
              ? 'The stage’s rules set the order with self.order = […], for example in on start(self). Until they do, every seat goes in seat order.'
              : 'Seats go in the order their markers come along the track: the first node first, and on one node, the top first. Seats with no marker on it go last.'
        }
      >
        <Segmented
          size="sm"
          value={stage.order}
          onChange={(order) => set({ order })}
          options={[
            { value: 'rotate', label: 'First seat moves on' },
            { value: 'track', label: 'Markers on a track' },
            { value: 'rules', label: 'Set by its rules' },
          ]}
        />
      </Field>
      {stage.order === 'track' && (
        <>
          <Field label="Track" hint="Its nodes, first to last.">
            {stage.track.length === 0 && <span className="text-[0.8125rem] text-muted">No nodes yet.</span>}
            <ol className="space-y-1">
              {stage.track.map((n, i) => (
                <li key={`${n}-${i}`} className="flex items-center gap-1">
                  <span className="w-5 shrink-0 text-right text-[0.75rem] text-muted tabular-nums">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[0.8125rem]" title={n}>
                    {label(n)}
                  </span>
                  <SmallButton label="Move up" disabled={i === 0} onClick={() => set({ track: stage.track.map((x, j) => (j === i - 1 ? stage.track[i] : j === i ? stage.track[i - 1] : x)) })}>
                    <ArrowUp className="size-3.5" />
                  </SmallButton>
                  <SmallButton label={`Remove ${label(n)}`} onClick={() => set({ track: stage.track.filter((_, j) => j !== i) })}>
                    <X className="size-3.5" />
                  </SmallButton>
                </li>
              ))}
            </ol>
            <div className="mt-1.5">
              <NodeSelect label="Add a node to the track" value={null} none="Add a node…" onChange={(n) => n && set({ track: [...stage.track, n] })} />
            </div>
          </Field>
          <Field label="Marker" hint="What marks a seat’s place on the track. The seat that owns it is the seat it marks.">
            <Select aria-label="Marker" value={stage.marker ?? ''} onChange={(e) => set({ marker: e.target.value || null })} className={selectClass}>
              <option value="">Anything the seat owns</option>
              {stage.marker && !things?.templates.some((t) => t.id === stage.marker || t.components.some((c) => c.id === stage.marker)) && <option value={stage.marker}>{stage.marker} (missing)</option>}
              {(things?.templates ?? []).map((t) => (
                <optgroup key={t.id} label={t.name}>
                  <option value={t.id}>Any {t.name}</option>
                  {t.components.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || c.id}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
        </>
      )}
    </>
  );
}

function StageEndField({ stage, set }: { stage: Stage; set: (p: StagePatch) => void }) {
  const e = stage.end;
  return (
    <Field label="A turn ends" hint={END_HINT[e.by]}>
      <Select aria-label="A turn ends" value={e.by} onChange={(ev) => set({ end: { by: ev.target.value as EndBy } })} className={selectClass}>
        {END_BYS.map((b) => (
          <option key={b} value={b}>
            {END_LABEL[b]}
          </option>
        ))}
      </Select>
      {e.by === 'actions' && (
        <div className="mt-1.5 flex items-center gap-2">
          <CountField label="Actions in a turn" value={e.count ?? 1} min={1} max={999} className="w-16" onCommit={(count) => set({ end: { count } })} />
          <span className="text-[0.8125rem] text-muted">{e.count === 1 ? 'action' : 'actions'}</span>
        </div>
      )}
      {e.by === 'passed' && (
        <div className="mt-1.5">
          <div className="text-[0.75rem] text-muted">Most actions in one turn</div>
          <NumberInput label="Most actions in one turn" value={e.count} empty="No limit" whole min={1} onCommit={(count) => set({ end: { count } })} />
        </div>
      )}
      {e.by === 'empty' && (
        <div className="mt-1.5 space-y-1.5">
          <NodeSelect label="The node that runs out" value={e.node} onChange={(node) => set({ end: { node } })} />
          <ResourceSelect label="What runs out" value={e.resource} none="Its things (it holds none)" onChange={(resource) => set({ end: { resource } })} />
        </div>
      )}
    </Field>
  );
}

// ---------------------------------------------------------------------------------
// Game-end conditions

type GameEndPatch = Omit<Extract<TimeOp, { op: 'set-game-end' }>, 'op' | 'id'>;

const CONCERNED: Record<EndKind, string> = {
  count: 'On a node in a per-seat zone, each seat whose copy meets it; on any other node, the seat that acted last.',
  things: 'On a node in a per-seat zone, each seat whose copy meets it; on any other node, the seat that acted last.',
  stage_runs: 'The seat that acted last.',
  repeat: 'The seat that acted last.',
  one_left: 'The seat that is left.',
};

export function GameEndDetail({ id }: { id: string }) {
  const { view, dispatch } = usePanel();
  const time = view.time!;
  const g = time.gameEnds.find((x) => x.id === id);
  if (!g) return <p className="text-sm text-muted">That is no longer in the project.</p>;
  const op = (o: BoardOp) => dispatch({ type: 'edit', op: o });
  const set = (p: GameEndPatch) => op({ op: 'set-game-end', id, ...p });
  const scored = g.outcome === 'highest' || g.outcome === 'lowest';
  const compare = (
    <Segmented
      size="sm"
      value={g.compare}
      onChange={(compare) => set({ compare })}
      options={[
        { value: 'at_least', label: 'At least' },
        { value: 'at_most', label: 'At most' },
      ]}
    />
  );

  return (
    <>
      <h3 className="text-lg">Game end</h3>
      {time.kept && <p className="text-[0.8125rem] text-accent">stages.json could not be read, so it is kept as it is. Mend or remove it, then open the project again to change the game-end conditions.</p>}
      <Field label="Name">
        <TextField label="Condition name" value={g.name} onCommit={(name) => set({ name })} />
      </Field>
      <Field label="ID">
        <IdField id={g.id} onRename={(to) => op({ op: 'rename', from: g.id, to })} problem={(to) => idProblemLocal(g.id, to)} />
      </Field>

      <Field label="Met when">
        <Select aria-label="Met when" value={g.kind} onChange={(e) => set({ kind: e.target.value as EndKind })} className={selectClass}>
          {END_KINDS.map((k) => (
            <option key={k} value={k}>
              {END_KIND_LABEL[k]}
            </option>
          ))}
        </Select>
        <div className="mt-1.5 space-y-1.5">
          {(g.kind === 'count' || g.kind === 'things') && <NodeSelect label="The node looked at" value={g.node} onChange={(node) => set({ node })} />}
          {g.kind === 'count' && <ResourceSelect label="The resource counted" value={g.resource} onChange={(resource) => set({ resource })} />}
          {g.kind === 'stage_runs' && <StageSelect label="The stage counted" value={g.stage} none="Choose a stage…" onChange={(stage) => set({ stage })} />}
          {(g.kind === 'count' || g.kind === 'things') && (
            <div className="flex items-center gap-2">
              {compare}
              <div className="w-20">
                <NumberInput label="Value" value={g.value} whole={g.kind === 'things'} min={g.kind === 'things' ? 0 : undefined} onCommit={(v) => v !== null && set({ value: v })} />
              </div>
              {g.kind === 'things' && <span className="text-[0.8125rem] text-muted">things</span>}
            </div>
          )}
          {(g.kind === 'stage_runs' || g.kind === 'repeat') && (
            <div className="flex items-center gap-2">
              <div className="w-20">
                <NumberInput label="Times" value={g.value} whole min={g.kind === 'repeat' ? 2 : 1} onCommit={(v) => v !== null && set({ value: v })} />
              </div>
              <span className="text-[0.8125rem] text-muted">{g.kind === 'repeat' ? 'times the same position comes up' : 'times it has ended'}</span>
            </div>
          )}
        </div>
      </Field>

      <Field label="Looked at" hint={g.check === null ? 'After every action (a condition counting a stage’s runs is looked at when that stage ends).' : 'Each time a run of that stage ends.'}>
        <StageSelect label="Looked at" value={g.check} none="After every action" onChange={(check) => set({ check })} />
      </Field>

      <Field label="Then" hint={g.outcome === 'seat_wins' || g.outcome === 'seat_out' ? `The seat concerned: ${CONCERNED[g.kind].charAt(0).toLowerCase()}${CONCERNED[g.kind].slice(1)}` : scored ? 'Seats with the same count share the win.' : undefined}>
        <Select aria-label="Then" value={g.outcome} onChange={(e) => set({ outcome: e.target.value as OutcomeKind })} className={selectClass}>
          {OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {OUTCOME_LABEL[o]}
            </option>
          ))}
        </Select>
        {scored && (
          <div className="mt-1.5 space-y-1.5">
            <NodeSelect label="Counted on" value={g.scoreNode} perSeatOnly none="Choose a node in a per-seat zone…" onChange={(scoreNode) => set({ scoreNode })} />
            <ResourceSelect label="The count compared" value={g.scoreResource} onChange={(scoreResource) => set({ scoreResource })} />
          </div>
        )}
      </Field>

      <Actions>
        <Act danger onClick={() => op({ op: 'delete-game-end', id })}>
          <Trash2 className="size-3.5" /> Delete
        </Act>
      </Actions>
    </>
  );
}

// ---------------------------------------------------------------------------------
// Shuffling at the start (Caleb: a node setting, on the node or its type)

export function ShuffleTypeField({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Field label="At the start" hint="Its nodes’ things start in a random order: the playtest’s seed decides it. A node can say otherwise.">
      <Check checked={value} onChange={onChange}>
        Shuffled at the start
      </Check>
    </Field>
  );
}

export function ShuffleNodeField({ value, typeValue, onChange }: { value: boolean | null; typeValue: boolean; onChange: (v: boolean | null) => void }) {
  return (
    <Field label="At the start" hint="Shuffled things start in a random order: the playtest’s seed decides it.">
      <Segmented<'type' | 'yes' | 'no'>
        size="sm"
        value={value === null ? 'type' : value ? 'yes' : 'no'}
        onChange={(v) => onChange(v === 'type' ? null : v === 'yes')}
        options={[
          { value: 'type', label: `As its type (${typeValue ? 'shuffled' : 'in order'})` },
          { value: 'yes', label: 'Shuffled' },
          { value: 'no', label: 'In order' },
        ]}
      />
    </Field>
  );
}

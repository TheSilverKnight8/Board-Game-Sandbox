import { useState } from 'react';
import { ArrowLeft, Check, Dices, Minus, MoveRight, Plus, RefreshCw, Shuffle, Sparkles, Target, Undo2, X } from 'lucide-react';
import { HOLDING_LABEL } from './ThingProperties';
import type { PlayAction } from '../lib/play/session';
import type { ActionButton, InspectView, PlayView, PropLine } from '../lib/play/view';
import { Field } from '../components/fields';
import { Button, Select, cx } from '../components/ui';
import { usePanel } from './context';
import { Act, Actions, Mono } from './parts';

/**
 * The properties panel in a playtest (SPEC: Playtest and debug: inspect any game object's
 * state): the playtest itself, or a place or a thing looked at on the board. Forcing a draw
 * or a roll is done from here (Caleb).
 */
export function PlayDetail({ play }: { play: PlayView }) {
  const { dispatch } = usePanel();
  const send = (action: PlayAction) => dispatch({ type: 'play', action });
  const i = play.inspect;
  const ask = play.ask && <AskDetail ask={play.ask} send={send} />;
  if (!i)
    return (
      <>
        {ask}
        <Overview play={play} send={send} />
      </>
    );
  return (
    <>
      {ask}
      <button type="button" className="flex items-center gap-1 text-[0.8125rem] text-muted hover:text-ink" onClick={() => send({ do: 'inspect-none' })}>
        <ArrowLeft className="size-3.5" /> The playtest
      </button>
      {i.kind === 'place' ? <PlaceDetail i={i} play={play} send={send} /> : <ThingDetail i={i} play={play} send={send} />}
    </>
  );
}

/** The rules' question (Caleb: the choices marked on the board and listed, with Done when several are to be chosen). */
function AskDetail({ ask, send }: { ask: NonNullable<PlayView['ask']>; send: (a: PlayAction) => void }) {
  const picked = ask.options.filter((o) => o.picked).length;
  return (
    <section className="space-y-2 rounded-lg border border-accent/50 bg-accent/5 p-2.5" data-testid="play-ask">
      <h3 className="text-lg">{ask.prompt || 'Choose'}</h3>
      <p className="text-[0.8125rem] text-muted">
        The rules ask {ask.seatName} to choose {ask.count === 1 ? 'one' : ask.count} of these. They are marked on the board too.
      </p>
      {!ask.canAnswer && <p className="text-[0.8125rem] text-accent">Pass the device to {ask.seatName} to answer.</p>}
      <ul className="space-y-1" aria-label="Choices">
        {ask.options.map((o) => (
          <li key={o.index}>
            <button
              type="button"
              disabled={!ask.canAnswer}
              aria-pressed={o.picked}
              onClick={() => send({ do: 'pick', index: o.index })}
              className={cx(
                'flex w-full items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[0.8125rem] transition disabled:opacity-60',
                o.picked ? 'border-accent bg-accent/10' : 'border-line bg-surface hover:border-navy',
              )}
            >
              {o.picked ? <Check className="size-3.5 shrink-0 text-accent" /> : <Target className="size-3.5 shrink-0 text-muted" />}
              <span className="min-w-0 flex-1 truncate">{o.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-1.5">
        {ask.count > 1 && (
          <Button size="xs" variant="primary" disabled={!ask.canAnswer || picked !== ask.count} onClick={() => send({ do: 'answer' })}>
            <Check className="size-3.5" /> Done ({picked} of {ask.count})
          </Button>
        )}
        <Button size="xs" variant="ghost" onClick={() => send({ do: 'take-back' })} title="Takes back what led to the question">
          <Undo2 className="size-3.5" /> Take back
        </Button>
      </div>
    </section>
  );
}

/** Named actions offered as buttons (Caleb: by hand, plus named actions). */
function ActionButtons({ actions, send }: { actions: ActionButton[]; send: (a: PlayAction) => void }) {
  if (!actions.length) return null;
  return (
    <Field label="Actions">
      <div className="flex flex-wrap gap-1.5">
        {actions.map((a) => (
          <Button key={`${a.name}:${JSON.stringify(a.self)}`} size="xs" onClick={() => send({ do: 'action', name: a.name, self: a.self })} data-testid={`play-action-${a.name}`}>
            <Sparkles className="size-3.5" /> {a.label}
          </Button>
        ))}
      </div>
    </Field>
  );
}

/** Properties declared by rules, with their values now. */
function PropList({ label, props }: { label: string; props: PropLine[] }) {
  if (!props.length) return null;
  return (
    <Field label={label}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[0.8125rem]">
        {props.map((p) => (
          <div key={p.name} className="contents">
            <dt className="text-muted">{p.name}</dt>
            <dd className="min-w-0 break-words font-mono tabular-nums">{p.value}</dd>
          </div>
        ))}
      </dl>
    </Field>
  );
}

function Overview({ play, send }: { play: PlayView; send: (a: PlayAction) => void }) {
  return (
    <>
      <h3 className="text-lg">Playtest</h3>
      <Field label="Now">{play.status}</Field>
      {play.stages.length > 0 && <Field label="Stages">{play.stages.join(' › ')}</Field>}
      <Field label="Seats">
        <ul className="space-y-0.5">
          {play.seats.map((s) => (
            <li key={s.seat} className="flex items-center gap-1.5">
              <span className="size-2.5 rounded-full border border-line" style={{ background: s.color }} />
              {s.name}
              {s.out && <span className="text-[0.75rem] text-accent">out</span>}
              {play.over?.winners.includes(s.name) && <span className="text-[0.75rem] text-navy">won</span>}
            </li>
          ))}
        </ul>
      </Field>
      <Field label="Seed">
        <Mono>{play.seed}</Mono>
      </Field>
      <Field label="Viewing">{play.viewer === 'all' ? 'Everything (every seat’s things, face up to you)' : `${play.seats[play.viewer - 1]?.name}’s view`}</Field>
      <ActionButtons actions={play.actions} send={send} />
      <PropList label="The game" props={play.props.game} />
      {play.props.seats.map((s) => (
        <PropList key={s.name} label={s.name} props={s.props} />
      ))}
      {play.rules && (
        <Field label="Forced for the rules" hint="Look at a die to force the rules’ next roll, or at a thing to make it their next random pick (a draw from a bag, a shuffle’s top, random()).">
          {play.force.length === 0 ? (
            <span className="text-[0.8125rem] text-muted">Nothing: the seeded generator picks.</span>
          ) : (
            <div className="space-y-1">
              <ol className="list-inside list-decimal text-[0.8125rem]" data-testid="play-force">
                {play.force.map((f, n) => (
                  <li key={n}>{f}</li>
                ))}
              </ol>
              <Button size="xs" variant="ghost" onClick={() => send({ do: 'force-clear' })}>
                <X className="size-3.5" /> Clear
              </Button>
            </div>
          )}
        </Field>
      )}
      <p className="text-[0.8125rem] leading-relaxed text-muted">
        Drag a thing to another node to move it: from a stack its top, from a bag one at random. Drag a resource chip to move 1. Click a thing or a node to look at it here. Each action ends with End action; Cmd+Z takes back a change, or steps back through the log.
        {play.free ? ' Free move is on: channels, types and limits do not apply.' : ''}
      </p>
    </>
  );
}

function PlaceSelect({ play, value, onChange, label, not }: { play: PlayView; value: string; onChange: (v: string) => void; label: string; not?: string }) {
  return (
    <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 rounded-lg py-0 text-[0.8125rem]">
      <option value="">{label}…</option>
      {play.places
        .filter((p) => p.place !== not)
        .map((p) => (
          <option key={p.place} value={p.place}>
            {p.label}
          </option>
        ))}
    </Select>
  );
}

function PlaceDetail({ i, play, send }: { i: Extract<InspectView, { kind: 'place' }>; play: PlayView; send: (a: PlayAction) => void }) {
  const [to, setTo] = useState('');
  const [forced, setForced] = useState('');
  return (
    <>
      <h3 className="text-lg">{i.name}</h3>
      <ActionButtons actions={i.actions} send={send} />
      <PropList label="Properties" props={i.props} />
      <Field label="Holds things as">{HOLDING_LABEL[i.holds].label}</Field>
      <Field label={`Holds ${i.things.length}`} hint={i.holds === 'stack' && i.things.length > 1 ? 'The first is the top.' : undefined}>
        {i.things.length === 0 ? (
          <span className="text-muted">Nothing.</span>
        ) : (
          <ul className="max-h-60 space-y-0.5 overflow-y-auto scrollbar-thin" data-testid="play-place-things">
            {i.things.map((t) => (
              <li key={t.index}>
                <button type="button" className="flex w-full items-center gap-1.5 rounded px-1 text-left text-[0.8125rem] hover:bg-raised" onClick={() => send({ do: 'inspect-thing', place: i.place, index: t.index })}>
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  {t.known && t.face && <span className="shrink-0 text-[0.75rem] text-muted">{t.face}</span>}
                  {t.owner && <span className="shrink-0 text-[0.75rem] text-muted">{t.owner}’s</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Field>
      {i.things.length > 0 && (
        <Field label="Draw" hint={i.holds === 'bag' ? 'One comes out at random, unless you force which.' : 'The top comes off, unless you force which (a forced draw is marked in the log).'}>
          <div className="space-y-1.5">
            <PlaceSelect play={play} value={to} onChange={setTo} label="Draw to" not={i.place} />
            <Select aria-label="Which" value={forced} onChange={(e) => setForced(e.target.value)} className="h-8 rounded-lg py-0 text-[0.8125rem]">
              <option value="">{i.holds === 'bag' ? 'One at random' : 'The top one'}</option>
              {i.things.map((t) => (
                <option key={t.index} value={t.index}>
                  Force: {t.label}
                </option>
              ))}
            </Select>
            <Button size="xs" disabled={!to} onClick={() => send({ do: 'draw', from: i.place, to, index: forced === '' ? undefined : Number(forced) })}>
              <MoveRight className="size-3.5" /> Draw
            </Button>
          </div>
        </Field>
      )}
      <Field label="Counts">
        {i.counts.length === 0 && <span className="text-[0.8125rem] text-muted">None.</span>}
        <ul className="space-y-1">
          {i.counts.map((c) => (
            <li key={c.resource} className="flex items-center gap-1.5 text-[0.875rem]">
              <span className="size-2.5 rounded-full" style={{ background: c.color }} />
              <span className="min-w-0 flex-1 truncate">{c.name}</span>
              <Button size="xs" variant="ghost" aria-label={`One less ${c.name}`} onClick={() => send({ do: 'count', place: i.place, resource: c.resource, delta: -1 })}>
                <Minus className="size-3.5" />
              </Button>
              <span className="w-8 text-center font-mono tabular-nums" data-testid={`play-count-${c.resource}`}>
                {c.value}
              </span>
              <Button size="xs" variant="ghost" aria-label={`One more ${c.name}`} onClick={() => send({ do: 'count', place: i.place, resource: c.resource, delta: 1 })}>
                <Plus className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
        {i.more.length > 0 && (
          <Select aria-label="Add 1 of a resource" value="" onChange={(e) => e.target.value && send({ do: 'count', place: i.place, resource: e.target.value, delta: 1 })} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="mt-1.5">
            <option value="">Add 1 of…</option>
            {i.more.map((r) => (
              <option key={r.resource} value={r.resource}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Actions>
        {i.things.length > 1 && (
          <Act onClick={() => send({ do: 'shuffle', place: i.place })}>
            <Shuffle className="size-3.5" /> Shuffle
          </Act>
        )}
      </Actions>
    </>
  );
}

function ThingDetail({ i, play, send }: { i: Extract<InspectView, { kind: 'thing' }>; play: PlayView; send: (a: PlayAction) => void }) {
  const [to, setTo] = useState('');
  const [forced, setForced] = useState('');
  const [ruleFace, setRuleFace] = useState('');
  const turns = i.known ? i.faces.filter((f) => f !== i.face) : [];
  return (
    <>
      <h3 className="text-lg">{i.label}</h3>
      <ActionButtons actions={i.actions} send={send} />
      <PropList label="Properties" props={i.props} />
      <Field label="Template">{i.template}</Field>
      <Field label="Face up">{i.known ? (i.face ?? '–') + (i.faceDown ? ' (face down: the other seats see its back)' : '') : 'Hidden from this view'}</Field>
      <Field label="Owner">{i.owner ?? 'No one'}</Field>
      <Field label="In">
        <button type="button" className="text-navy underline decoration-line underline-offset-2 hover:decoration-accent" onClick={() => send({ do: 'inspect-place', place: i.place })}>
          {i.placeName}
        </button>
        {i.index > 0 && <span className="text-muted"> ({i.index + 1} from the top)</span>}
        {i.index === 0 && <span className="text-muted"> (on top)</span>}
      </Field>
      {i.faces.length > 1 && (
        <Field label="Turn or roll" hint="A forced roll is marked in the log.">
          <div className="flex flex-wrap gap-1.5">
            {i.known ? (
              turns.map((f) => (
                <Button key={f} size="xs" onClick={() => send({ do: 'flip', face: f })}>
                  <RefreshCw className="size-3.5" /> To {f}
                </Button>
              ))
            ) : (
              <Button size="xs" onClick={() => send({ do: 'flip' })}>
                <RefreshCw className="size-3.5" /> Turn over
              </Button>
            )}
            <Button size="xs" onClick={() => send({ do: 'roll' })}>
              <Dices className="size-3.5" /> Roll
            </Button>
          </div>
          <div className="mt-1.5 flex gap-1.5">
            <Select aria-label="Force a roll" value={forced} onChange={(e) => setForced(e.target.value)} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="flex-1">
              <option value="">Force a roll…</option>
              {i.faces.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>
            <Button size="xs" disabled={!forced} onClick={() => send({ do: 'roll', forced })}>
              Roll it
            </Button>
          </div>
        </Field>
      )}
      <Field label="Move">
        <div className="flex gap-1.5">
          <div className="min-w-0 flex-1">
            <PlaceSelect play={play} value={to} onChange={setTo} label="Move to" not={i.place} />
          </div>
          <Button size="xs" disabled={!to} onClick={() => send({ do: 'move', to })}>
            <MoveRight className="size-3.5" /> Move
          </Button>
        </div>
      </Field>
      {play.rules && (
        <Field label="Force for the rules" hint="Queued for the rules’ next random pick or roll; the playtest’s overview lists the queue.">
          <div className="space-y-1.5">
            <Button size="xs" onClick={() => send({ do: 'force', thing: true })}>
              <Target className="size-3.5" /> Their next random pick
            </Button>
            {i.faces.length > 1 && (
              <div className="flex gap-1.5">
                <Select aria-label="The rules’ next roll" value={ruleFace} onChange={(e) => setRuleFace(e.target.value)} className="h-8 rounded-lg py-0 text-[0.8125rem]" wrapperClassName="flex-1">
                  <option value="">Their next roll shows…</option>
                  {i.faces.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </Select>
                <Button size="xs" disabled={!ruleFace} onClick={() => send({ do: 'force', face: ruleFace })}>
                  Queue
                </Button>
              </div>
            )}
          </div>
        </Field>
      )}
    </>
  );
}

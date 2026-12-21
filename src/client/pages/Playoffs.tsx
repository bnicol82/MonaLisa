import { Fragment, useState } from 'react';
import { Columns2, Medal, Rows3 } from 'lucide-react';
import { useLeague } from './LeagueLayout';
import { ErrorNote, Loading, Segmented } from '../components/ui';
import { PlayerSheet } from '../components/PlayerSheet';
import { NflTeamSheet } from '../components/NflTeamSheet';
import { NflLogo, nflTeamName, useNfl } from '../nfl';
import { fmtRecord, type NflGame, type NflStandingRow } from '../../shared/standings';
import type { Conference } from '../../shared/nfl';
import type { NflStandings, PlayerInfo } from '../../shared/types';
import { weekLabel } from '../../shared/weeks';

/** "AFC East" → "AFCE" */
const divAbbr = (division: string) => division.replace(/^(AFC|NFC) (\w).*$/, '$1$2');
const CONF_KEY = 'monalisa:conference';
// A new key, so everyone starts on the side-by-side view (the new default).
const VIEW_KEY = 'monalisa:playoff-view-v2';
const pct = (n: number) => (n >= 1 ? '1.000' : n.toFixed(3).replace(/^0/, ''));
const CLINCH_TITLE: Record<string, string> = {
  '*': 'Clinched the #1 seed',
  z: 'Clinched the division',
  x: 'Clinched a playoff spot',
  e: 'Eliminated',
};

/**
 * The NFL playoff picture: each conference in seed order (division leaders, wild cards, the
 * hunt, eliminated), with records and splits. Tap a team for its schedule, depth chart,
 * stats and injuries.
 */
export function PlayoffsPage() {
  const { league } = useLeague();
  const { data, error } = useNfl();
  const [conf, setConf] = useState<Conference>(() => (localStorage.getItem(CONF_KEY) === 'NFC' ? 'NFC' : 'AFC'));
  const [team, setTeam] = useState<string | null>(null);
  // Table (one conference, full splits) or the AFC and NFC side by side.
  const [view, setView] = useState<'table' | 'split'>(() =>
    localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'split',
  );
  const [player, setPlayer] = useState<PlayerInfo | null>(null);

  if (error && !data) return <ErrorNote error={error} />;
  if (!data) return <Loading label="Drawing up the playoff picture…" />;

  const rows = data.conferences.find((c) => c.name === conf)?.rows ?? [];
  const post = data.phase !== 'regular';
  // Sections: in the regular season, leaders → wild cards → the hunt → eliminated.
  const ordered = post
    ? rows
    : [
        ...rows.filter((r) => r.seed != null),
        ...rows.filter((r) => r.seed == null && r.status !== 'out'),
        ...rows.filter((r) => r.status === 'out'),
      ];
  const sectionFor = (r: NflStandingRow): string =>
    post
      ? r.seed != null
        ? 'Playoff teams'
        : 'Season over'
      : r.status === 'division'
        ? 'Division leaders'
        : r.status === 'wildcard'
          ? 'Wild card'
          : r.status === 'hunt'
            ? 'In the hunt'
            : 'Eliminated';

  const myPlayers = Object.values(data.mine).reduce((a, b) => a + b, 0);
  const myIn = Object.entries(data.mine).reduce((n, [t, c]) => n + (data.marks[t] ? c : 0), 0);

  return (
    <div className="stack">
      <div className="row between wrap">
        <div>
          <h2>Playoff picture</h2>
          <p className="small muted" style={{ margin: 0 }}>
            {data.phase === 'done'
              ? `${data.season} season complete`
              : data.weekLabel
                ? `${data.season} · ${data.weekLabel}`
                : `${data.season} season`}
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-small btn-ghost po-view-btn"
            aria-pressed={view === 'split'}
            onClick={() => {
              const next = view === 'split' ? 'table' : 'split';
              setView(next);
              localStorage.setItem(VIEW_KEY, next);
            }}
          >
            {view === 'split' ? <Rows3 size={16} /> : <Columns2 size={16} />}
            {view === 'split' ? 'Table' : 'AFC | NFC'}
          </button>
          {view === 'table' && (
            <Segmented
              label="Conference"
              value={conf}
              onChange={(c) => {
                setConf(c);
                localStorage.setItem(CONF_KEY, c);
              }}
              options={[
                { value: 'AFC', label: 'AFC' },
                { value: 'NFC', label: 'NFC' },
              ]}
            />
          )}
        </div>
      </div>

      {league.myTeamId != null && myPlayers > 0 && (
        <div className="callout small">
          <span className="po-badge lg" aria-hidden="true">
            <Medal size={15} />
          </span>
          <span className="grow">
            <strong>
              {myIn} of your {myPlayers} players
            </strong>{' '}
            {post ? 'are on teams still alive.' : 'are on teams in playoff position.'}
          </span>
        </div>
      )}

      {view === 'split' ? (
        <SplitPicture data={data} onTeam={setTeam} />
      ) : (
        <section className="card flush">
          <div className="table-scroll">
            <table className="nfl-table">
              <thead>
                <tr>
                  <th className="sticky-col nfl-team-col">{conf}</th>
                  <th>W-L{rows.some((r) => r.record.t) ? '-T' : ''}</th>
                  <th>PCT</th>
                  <th>DIV</th>
                  <th>CONF</th>
                  <th>PF</th>
                  <th>PA</th>
                  <th>DIFF</th>
                  <th>STRK</th>
                </tr>
              </thead>
              <tbody>
                {ordered.map((r, i) => {
                  const section = sectionFor(r);
                  const newSection = i === 0 || sectionFor(ordered[i - 1]!) !== section;
                  const mine = data.mine[r.team] ?? 0;
                  const diff = r.pf - r.pa;
                  return (
                    <Fragment key={r.team}>
                      {newSection && (
                        <tr className="nfl-section">
                          <td colSpan={9}>
                            <span>{section}</span>
                          </td>
                        </tr>
                      )}
                      <tr
                        className={`nfl-row ${post && r.seed != null && r.alive === false ? 'is-out' : ''}`}
                        onClick={() => setTeam(r.team)}
                      >
                        <td className="sticky-col nfl-team-col">
                          <button
                            type="button"
                            className="nfl-team-btn"
                            aria-label={`${nflTeamName(r.team, true)}, details`}
                          >
                            <span className="nfl-rank">{i + 1}</span>
                            <NflLogo team={r.team} size={26} />
                            <span className="nfl-name ellipsis">{nflTeamName(r.team)}</span>
                            {r.clinch && (
                              <span
                                className={`clinch clinch-${r.clinch === '*' ? 'star' : r.clinch}`}
                                title={CLINCH_TITLE[r.clinch]}
                              >
                                {r.clinch}
                              </span>
                            )}
                            {mine > 0 && (
                              <span className="mine-dot" title={`${mine} of your players`}>
                                {mine}
                              </span>
                            )}
                          </button>
                          {post && r.seed != null && (
                            <span className={`alive-tag ${r.alive ? 'on' : ''}`}>
                              {r.alive ? (data.phase === 'done' ? 'Champs' : 'Alive') : `Out · ${r.outIn}`}
                            </span>
                          )}
                        </td>
                        <td>{fmtRecord(r.record)}</td>
                        <td>{pct(r.pct)}</td>
                        <td>{fmtRecord(r.div)}</td>
                        <td>{fmtRecord(r.conf)}</td>
                        <td>{r.pf}</td>
                        <td>{r.pa}</td>
                        <td className={diff > 0 ? 'pos-diff' : diff < 0 ? 'neg-diff' : ''}>
                          {diff > 0 ? '+' : ''}
                          {diff}
                        </td>
                        <td>{r.streak ?? '–'}</td>
                      </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data.postGames.length > 0 && <PostGames games={data.postGames} onTeam={setTeam} />}

      <div className="legend tiny faint">
        <span>
          <b className="clinch clinch-star">*</b> #1 seed
        </span>
        <span>
          <b className="clinch clinch-z">z</b> division
        </span>
        <span>
          <b className="clinch clinch-x">x</b> playoff spot
        </span>
        <span>
          <b className="clinch clinch-e">e</b> eliminated
        </span>
        <span>
          <span className="po-badge" aria-hidden="true">
            <Medal size={11} strokeWidth={2.5} />
          </span>{' '}
          marks players on these playoff teams everywhere in the app
        </span>
      </div>
      <p className="tiny faint" style={{ margin: 0 }}>
        Worked out from Sleeper’s game stats. Seeds use the NFL’s main tiebreakers (head-to-head, division and
        conference record, strength of victory and schedule, points); clinch marks appear once no result can change
        them.
      </p>

      <NflTeamSheet
        league={league}
        team={team}
        onClose={() => setTeam(null)}
        onPlayer={(p) => {
          setTeam(null);
          setPlayer(p);
        }}
      />
      <PlayerSheet league={league} player={player} onClose={() => setPlayer(null)} />
    </div>
  );
}

/** The playoff picture with the AFC on the left and the NFC on the right, slot by slot. */
function SplitPicture({ data, onTeam }: { data: NflStandings; onTeam: (t: string) => void }) {
  const post = data.phase !== 'regular';
  const conf = (name: string) => data.conferences.find((c) => c.name === name)?.rows ?? [];
  const slots = [1, 2, 3, 4, 5, 6, 7].map((seed) => ({ seed, label: seed <= 4 ? String(seed) : `WC${seed - 4}` }));
  // One tight row per team: seed, logo, name, record.
  const cell = (r: NflStandingRow | undefined, label?: string) => {
    if (!r) return <div className="po-cell empty">{label && <span className="po-slot">{label}</span>}–</div>;
    const mine = data.mine[r.team] ?? 0;
    const out = post && r.seed != null && r.alive === false;
    const fate =
      post && r.seed != null ? (r.alive ? (data.phase === 'done' ? 'Champs' : 'Alive') : `Out (${r.outIn})`) : null;
    return (
      <button
        type="button"
        className={`po-cell ${out ? 'is-out' : ''}`}
        onClick={() => onTeam(r.team)}
        title={fate ?? undefined}
        aria-label={`${label ? `${label.startsWith('WC') ? `Wild card ${label.slice(2)}` : `${label} seed`}: ` : ''}${nflTeamName(r.team, true)}, ${r.division}, ${fmtRecord(r.record)}${fate ? `, ${fate}` : ''}`}
      >
        {label && <span className="po-slot">{label}</span>}
        <NflLogo team={r.team} size={18} />
        <span className="po-name">{nflTeamName(r.team)}</span>
        {r.clinch && <span className={`clinch clinch-${r.clinch === '*' ? 'star' : r.clinch}`}>{r.clinch}</span>}
        {mine > 0 && <span className="mine-dot">{mine}</span>}
        <span className="po-side">
          <span className="po-rec">{fmtRecord(r.record)}</span>
          <span className="po-div" title={r.division}>
            {divAbbr(r.division)}
          </span>
        </span>
      </button>
    );
  };
  const rest = (name: string, which: 'hunt' | 'out') =>
    conf(name).filter(
      (r) => r.seed == null && (post ? which === 'out' : which === 'out' ? r.status === 'out' : r.status !== 'out'),
    );
  const extra = (title: string, which: 'hunt' | 'out') => {
    const afc = rest('AFC', which);
    const nfc = rest('NFC', which);
    if (afc.length + nfc.length === 0) return null;
    return (
      <>
        <div className="po-split-head">{title}</div>
        <div className="po-split">
          <div className="po-col">
            {afc.length ? (
              afc.map((r) => <Fragment key={r.team}>{cell(r)}</Fragment>)
            ) : (
              <div className="po-cell empty">–</div>
            )}
          </div>
          <div className="po-col">
            {nfc.length ? (
              nfc.map((r) => <Fragment key={r.team}>{cell(r)}</Fragment>)
            ) : (
              <div className="po-cell empty">–</div>
            )}
          </div>
        </div>
      </>
    );
  };
  return (
    <section className="card po-split-card">
      <div className="po-split po-split-confs">
        <div className="po-conf afc">AFC</div>
        <div className="po-conf nfc">NFC</div>
      </div>
      {slots.map(({ seed, label }) => (
        <Fragment key={seed}>
          {seed === 1 && <div className="po-split-head">{post ? 'Division winners' : 'Division leaders'}</div>}
          {seed === 5 && <div className="po-split-head">Wild cards</div>}
          <div className="po-split">
            {cell(
              conf('AFC').find((r) => r.seed === seed),
              label,
            )}
            {cell(
              conf('NFC').find((r) => r.seed === seed),
              label,
            )}
          </div>
        </Fragment>
      ))}
      {!post && extra('In the hunt', 'hunt')}
      {extra(post ? 'Season over' : 'Eliminated', 'out')}
    </section>
  );
}

function PostGames({ games, onTeam }: { games: NflGame[]; onTeam: (t: string) => void }) {
  const rounds = [...new Set(games.map((g) => g.week))];
  return (
    <section className="stack-sm">
      <h3>Postseason</h3>
      {rounds.map((w) => (
        <div key={w} className="card post-round">
          <div className="tiny faint" style={{ fontWeight: 750, letterSpacing: '0.08em' }}>
            {weekLabel(w).toUpperCase()}
          </div>
          {games
            .filter((g) => g.week === w)
            .map((g) => {
              const final = g.status === 'complete' && g.homePts != null;
              const side = (t: string, pts: number | null, won: boolean) => (
                <button type="button" className={`post-side ${final && !won ? 'lost' : ''}`} onClick={() => onTeam(t)}>
                  <NflLogo team={t} size={22} />
                  <span className="grow">{nflTeamName(t)}</span>
                  <b>{pts ?? ''}</b>
                </button>
              );
              return (
                <div key={g.id} className="post-game">
                  {side(g.away, g.awayPts, (g.awayPts ?? 0) > (g.homePts ?? 0))}
                  {side(g.home, g.homePts, (g.homePts ?? 0) > (g.awayPts ?? 0))}
                  <span className="tiny faint">
                    {final ? 'Final' : g.status === 'in_game' ? 'Live' : (g.date ?? '')}
                  </span>
                </div>
              );
            })}
        </div>
      ))}
    </section>
  );
}

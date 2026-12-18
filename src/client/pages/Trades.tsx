/**
 * Trades: offers to answer, trades under review (the commissioner's call, or a league vote),
 * and how past trades ended. Managers build an offer from both rosters.
 */
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, Check, Plus, X } from 'lucide-react';
import { api } from '../api';
import { useAction, useApi } from '../hooks';
import { useLeague } from './LeagueLayout';
import { Card, Empty, ErrorNote, Loading, TeamAvatar } from '../components/ui';
import { PlayerRow } from '../components/PlayerRow';
import { PlayerSheet } from '../components/PlayerSheet';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import type { LeagueDetail, PlayerInfo, TeamDetail, TeamSummary, TradeView, TradesResponse } from '../../shared/types';
import { MAX_TRADE_PLAYERS, TRADE_MODE_LABELS, TRADE_NOTE_MAX } from '../../shared/trades';
import { fmtCountdown, fmtDateTime } from '../format';

const STATUS_LABELS: Record<TradeView['status'], string> = {
  proposed: 'Waiting for an answer',
  review: 'Under review',
  done: 'Done',
  declined: 'Declined',
  cancelled: 'Called off',
  vetoed: 'Vetoed',
  failed: 'Didn’t go through',
};

export function TradesPage() {
  const { league, reload: reloadLeague } = useLeague();
  const trades = useApi<TradesResponse>(`/leagues/${league.id}/trades`, 30_000);
  const [params, setParams] = useSearchParams();
  const withTeam = params.get('with') ? Number(params.get('with')) : null;
  const [building, setBuilding] = useState<number | 'pick' | null>(withTeam);
  const [sheetPlayer, setSheetPlayer] = useState<PlayerInfo | null>(null);
  const teamById = useMemo(() => new Map(league.teams.map((t) => [t.id, t])), [league.teams]);

  useEffect(() => {
    if (withTeam != null) setBuilding(withTeam);
  }, [withTeam]);

  if (trades.error) return <ErrorNote error={trades.error} />;
  if (!trades.data) return <Loading />;
  const data = trades.data;
  const canTrade = data.mode !== 'off' && league.myTeamId != null && league.draftStatus === 'complete';
  const waiting = data.trades.filter((t) => t.can.accept || t.can.approve || (t.can.vote && t.myVote == null));
  const open = data.trades.filter((t) => (t.status === 'proposed' || t.status === 'review') && !waiting.includes(t));
  const past = data.trades.filter((t) => t.status !== 'proposed' && t.status !== 'review');
  const refresh = async () => {
    await Promise.all([trades.reload(), reloadLeague()]);
  };
  const closeBuilder = () => {
    setBuilding(null);
    if (withTeam != null) setParams({}, { replace: true });
  };

  return (
    <div className="stack">
      <Card
        title="Trades"
        actions={
          canTrade ? (
            <button className="btn btn-small btn-gold" onClick={() => setBuilding('pick')}>
              <Plus size={16} /> New trade
            </button>
          ) : undefined
        }
      >
        <p className="muted small" style={{ margin: 0 }}>
          {data.mode === 'off'
            ? 'Trades are turned off in this league.'
            : league.draftStatus !== 'complete'
              ? 'Trades open after the draft.'
              : data.mode === 'vote'
                ? `${TRADE_MODE_LABELS.vote}: once a trade is accepted, the other managers have ${data.reviewHours} hours to veto it.`
                : TRADE_MODE_LABELS[data.mode] + '.'}
        </p>
      </Card>

      {waiting.length > 0 && (
        <section className="stack-sm">
          <div className="section-title">
            <h2>Waiting on you</h2>
          </div>
          {waiting.map((t) => (
            <TradeCard key={t.id} trade={t} data={data} league={league} teamById={teamById} onChange={refresh} onPlayer={setSheetPlayer} />
          ))}
        </section>
      )}
      {open.length > 0 && (
        <section className="stack-sm">
          <div className="section-title">
            <h2>Open trades</h2>
          </div>
          {open.map((t) => (
            <TradeCard key={t.id} trade={t} data={data} league={league} teamById={teamById} onChange={refresh} onPlayer={setSheetPlayer} />
          ))}
        </section>
      )}
      {past.length > 0 && (
        <section className="stack-sm">
          <div className="section-title">
            <h2>History</h2>
          </div>
          {past.map((t) => (
            <TradeCard key={t.id} trade={t} data={data} league={league} teamById={teamById} onChange={refresh} onPlayer={setSheetPlayer} />
          ))}
        </section>
      )}
      {data.trades.length === 0 && data.mode !== 'off' && (
        <Empty emoji="🤝" title="No trades yet">
          {canTrade ? 'Tap New trade, or open another team’s page and tap Propose a trade.' : null}
        </Empty>
      )}

      {canTrade && building != null && (
        <TradeBuilder
          league={league}
          initialTeam={building === 'pick' ? null : building}
          onClose={closeBuilder}
          onSent={async () => {
            closeBuilder();
            await refresh();
          }}
        />
      )}
      <PlayerSheet league={league} player={sheetPlayer} onClose={() => setSheetPlayer(null)} />
    </div>
  );
}

function TradeSide({
  team,
  ids,
  players,
  onPlayer,
}: {
  team: TeamSummary | undefined;
  ids: string[];
  players: Record<string, PlayerInfo>;
  onPlayer: (p: PlayerInfo) => void;
}) {
  return (
    <div className="trade-side">
      <div className="trade-side-head">
        {team && <TeamAvatar team={team} size={24} />}
        <strong className="ellipsis">{team?.name ?? 'A team'}</strong>
        <span className="tiny faint">gives</span>
      </div>
      {ids.map((id) => {
        const p = players[id];
        return p ? (
          <PlayerRow key={id} player={p} onClick={() => onPlayer(p)} />
        ) : (
          <div key={id} className="small muted">
            {id}
          </div>
        );
      })}
    </div>
  );
}

function TradeCard({
  trade,
  data,
  league,
  teamById,
  onChange,
  onPlayer,
}: {
  trade: TradeView;
  data: TradesResponse;
  league: LeagueDetail;
  teamById: Map<number, TeamSummary>;
  onChange: () => Promise<void>;
  onPlayer: (p: PlayerInfo) => void;
}) {
  const action = useAction();
  const toast = useToast();
  const act = (what: string, body: unknown, done: string, emoji: string, confirm?: string) => {
    if (confirm && !window.confirm(confirm)) return;
    void action.run(async () => {
      await api(`/leagues/${league.id}/trades/${trade.id}/${what}`, { body });
      toast(done, emoji);
      await onChange();
    });
  };
  const from = teamById.get(trade.fromTeamId);
  const to = teamById.get(trade.toTeamId);
  const open = trade.status === 'proposed' || trade.status === 'review';
  const left = trade.reviewEndsAt ? fmtCountdown(trade.reviewEndsAt) : null;
  return (
    <div className={`trade-card status-${trade.status}`}>
      <div className="trade-card-top">
        <span className={`trade-status s-${trade.status}`}>{STATUS_LABELS[trade.status]}</span>
        <span className="tiny faint grow">{fmtDateTime(trade.closedAt ?? trade.respondedAt ?? trade.createdAt)}</span>
      </div>
      <div className="trade-sides">
        <TradeSide team={from} ids={trade.give} players={data.players} onPlayer={onPlayer} />
        <span className="trade-swap" aria-hidden="true">
          <ArrowLeftRight size={18} />
        </span>
        <TradeSide team={to} ids={trade.get} players={data.players} onPlayer={onPlayer} />
      </div>
      {trade.note && <p className="trade-note">“{trade.note}”</p>}
      {trade.status === 'review' && data.mode === 'vote' && trade.vetoesNeeded != null && (
        <p className="small muted">
          🗳️ {trade.vetoes} of {trade.vetoesNeeded} vetoes needed to stop it{left ? ` · voting closes in ${left}` : ''}
          {trade.myVote && ` · you voted to ${trade.myVote === 'veto' ? 'veto' : 'let it stand'}`}
        </p>
      )}
      {trade.status === 'review' && data.mode === 'commissioner' && <p className="small muted">Waiting for the commissioner to approve it.</p>}
      {trade.resultNote && !open && <p className="small muted">{trade.resultNote}</p>}
      <ErrorNote error={action.error} />
      {open && (
        <div className="row wrap trade-actions">
          {trade.can.accept && (
            <button className="btn btn-small btn-gold" disabled={action.busy} onClick={() => act('accept', {}, 'Trade accepted', '🤝')}>
              <Check size={16} /> Accept
            </button>
          )}
          {trade.can.decline && (
            <button className="btn btn-small btn-ghost" disabled={action.busy} onClick={() => act('decline', {}, 'Trade declined', '👋')}>
              Decline
            </button>
          )}
          {trade.can.vote && (
            <>
              <button
                className={`btn btn-small ${trade.myVote === 'veto' ? 'btn-danger' : 'btn-ghost'}`}
                disabled={action.busy}
                onClick={() => act('vote', { veto: true }, 'You voted to veto', '🛑')}
              >
                Veto
              </button>
              <button
                className={`btn btn-small ${trade.myVote === 'keep' ? 'btn-gold' : 'btn-ghost'}`}
                disabled={action.busy}
                onClick={() => act('vote', { veto: false }, 'You voted to let it stand', '👍')}
              >
                Let it stand
              </button>
            </>
          )}
          {trade.can.approve && (
            <button
              className="btn btn-small btn-gold"
              disabled={action.busy}
              onClick={() => act('approve', {}, 'Trade approved', '✅', 'Approve this trade now? The players move right away.')}
            >
              Approve
            </button>
          )}
          {trade.can.veto && (
            <button
              className="btn btn-small btn-danger"
              disabled={action.busy}
              onClick={() => act('veto', {}, 'Trade vetoed', '🛑', 'Veto this trade as commissioner?')}
            >
              Commissioner veto
            </button>
          )}
          {trade.can.cancel && (
            <button className="btn btn-small btn-link" disabled={action.busy} onClick={() => act('cancel', {}, 'Trade called off', '↩️', 'Call off this trade?')}>
              <X size={15} /> Call it off
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Build an offer: pick a team, then players from each roster. */
function TradeBuilder({
  league,
  initialTeam,
  onClose,
  onSent,
}: {
  league: LeagueDetail;
  initialTeam: number | null;
  onClose: () => void;
  onSent: () => Promise<void>;
}) {
  const others = league.teams.filter((t) => t.id !== league.myTeamId);
  const [teamId, setTeamId] = useState<number | null>(initialTeam ?? null);
  const mine = useApi<TeamDetail>(`/leagues/${league.id}/teams/${league.myTeamId}`);
  const theirs = useApi<TeamDetail>(teamId != null ? `/leagues/${league.id}/teams/${teamId}` : null);
  const [give, setGive] = useState<string[]>([]);
  const [get, setGet] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const action = useAction();
  const toast = useToast();

  useEffect(() => setGet([]), [teamId]);
  const flip = (list: string[], set: (v: string[]) => void, id: string) =>
    set(list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX_TRADE_PLAYERS ? list : [...list, id]);

  const roster = (detail: TeamDetail | null, picked: string[], set: (v: string[]) => void) =>
    detail ? (
      detail.roster.length === 0 ? (
        <p className="small muted">No players.</p>
      ) : (
        detail.roster.map((p) => (
          <PlayerRow
            key={p.id}
            player={p}
            state={picked.includes(p.id) ? 'selected' : undefined}
            onClick={() => flip(picked, set, p.id)}
            label={`${picked.includes(p.id) ? 'Take out' : 'Put in'} ${p.name}`}
            leading={<input type="checkbox" readOnly checked={picked.includes(p.id)} tabIndex={-1} aria-hidden="true" />}
          />
        ))
      )
    ) : (
      <Loading />
    );

  const send = () =>
    void action.run(async () => {
      await api(`/leagues/${league.id}/trades`, { body: { toTeamId: teamId, give, get, note: note.trim() || null } });
      toast('Trade offer sent', '📨');
      await onSent();
    });

  const them = teamId != null ? league.teams.find((t) => t.id === teamId) : undefined;
  return (
    <Sheet open onClose={onClose} title="New trade">
      <div className="stack">
        <label className="field">
          <span className="field-label">Trade with</span>
          <select value={teamId ?? ''} onChange={(e) => setTeamId(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Pick a team…</option>
            {others.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.managerName})
              </option>
            ))}
          </select>
        </label>
        {teamId != null && (
          <>
            <div>
              <div className="section-title">
                <h3>You give {give.length > 0 && <span className="muted">· {give.length}</span>}</h3>
              </div>
              {roster(mine.data, give, setGive)}
            </div>
            <div>
              <div className="section-title">
                <h3>
                  You get from {them?.name ?? 'them'} {get.length > 0 && <span className="muted">· {get.length}</span>}
                </h3>
              </div>
              {roster(theirs.data, get, setGet)}
            </div>
            <label className="field">
              <span className="field-label">Note (optional)</span>
              <input value={note} maxLength={TRADE_NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="Make your pitch…" />
            </label>
            <ErrorNote error={action.error} />
            <button className="btn btn-gold btn-block" disabled={action.busy || give.length === 0 || get.length === 0} onClick={send}>
              Send offer · {give.length} for {get.length}
            </button>
            <p className="tiny faint">Rosters hold {league.rosterSize} players, so uneven trades need room on the team getting more players.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

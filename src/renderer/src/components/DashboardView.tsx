import { AlertTriangle, ArrowDownRight, ArrowUpRight, CircleDollarSign, Layers3, PieChart, ShieldCheck, TrendingDown, TrendingUp, WalletCards } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DashboardData, Holding } from '@/shared/types';
import { formatDate, formatMoney, pnlClass } from '../lib/format';
import { Badge, Card, EmptyState } from './ui';
import { Chart } from './Chart';

export function DashboardView({ data, holdings, language }: { data: DashboardData; holdings: Holding[]; language: string }) {
  const { t } = useTranslation();
  const money = (value: number) => formatMoney(value, data.currency, language);
  const signed = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(2)}%`;
  type Tone = 'green' | 'red' | 'neutral';
  const changeTone = (value: number): Tone => (value > 0 ? 'green' : value < 0 ? 'red' : 'neutral');

  const lineOption = {
    backgroundColor: 'transparent', animationDuration: 600,
    tooltip: { trigger: 'axis', backgroundColor: '#151923', borderColor: '#2a3040', textStyle: { color: '#e5e7eb' }, valueFormatter: (value: number) => money(value) },
    grid: { left: 16, right: 18, top: 20, bottom: 14, containLabel: true },
    xAxis: { type: 'category', boundaryGap: false, data: data.timeline.map((point) => new Date(point.at).toLocaleDateString(language)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: '#5f687c', fontSize: 10 } },
    yAxis: { type: 'value', splitNumber: 4, axisLabel: { color: '#5f687c', formatter: (value: number) => `${Math.round(value / 100 / 1000)}k` }, splitLine: { lineStyle: { color: 'rgba(255,255,255,.045)' } } },
    series: [
      { name: 'Portfolio', type: 'line', smooth: 0.35, showSymbol: data.timeline.length < 3, data: data.timeline.map((point) => point.valueMinor),
        lineStyle: { color: '#9b79ff', width: 3 }, itemStyle: { color: '#a78bfa' },
        areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(139,92,246,.28)' }, { offset: 1, color: 'rgba(139,92,246,0)' }] } } },
      { name: t('deposits'), type: 'line', smooth: true, showSymbol: false, data: data.timeline.map((point) => point.depositsMinor), lineStyle: { color: '#364153', width: 1.5, type: 'dashed' } }
    ]
  };

  const pieOption = {
    tooltip: { trigger: 'item', formatter: (params: { name: string; value: number; percent: number }) => `${params.name}<br/>${money(params.value)} · ${params.percent}%`, backgroundColor: '#151923', borderColor: '#2a3040', textStyle: { color: '#e5e7eb' } },
    series: [{ type: 'pie', radius: ['66%', '88%'], center: ['50%', '48%'], minAngle: 4, itemStyle: { borderColor: '#11141d', borderWidth: 4, borderRadius: 6 }, label: { show: false }, data: data.allocation.map((item) => ({ name: item.name, value: item.valueMinor, itemStyle: { color: item.color } })) }]
  };

  const metrics = [
    { label: t('totalValue'), value: money(data.totalValueMinor), tone: 'violet' as const, icon: WalletCards, badge: signed(data.change24hPercent), badgeTone: changeTone(data.change24hPercent), caption: t('change24h') },
    { label: t('costBasis'), value: money(data.costBasisMinor), tone: 'neutral' as const, icon: Layers3, badge: `${data.coveragePercent.toFixed(0)}%`, badgeTone: 'neutral' as const, caption: t('coverage') },
    { label: t('unrealized'), value: money(data.unrealizedPnlMinor), tone: 'neutral' as const, icon: CircleDollarSign, badge: signed(data.change7dPercent), badgeTone: changeTone(data.change7dPercent), caption: t('change7d'), pnl: true },
    { label: t('realizedPnl'), value: money(data.realizedPnlMinor), tone: 'neutral' as const, icon: ShieldCheck, badge: data.realizedUnpricedCount ? t('unpricedSales', { count: data.realizedUnpricedCount }) : '', badgeTone: data.realizedUnpricedCount ? 'amber' as const : 'green' as const, caption: t('activity') }
  ];

  return <div className="space-y-6">
    <div className="flex items-end justify-between">
      <div><h2 className="text-3xl font-semibold tracking-[-.035em] text-white">{t('welcome')}</h2><p className="mt-2 text-sm text-slate-500">{t('livePortfolio')}</p></div>
      <Badge tone={data.issuesCount ? 'amber' : 'green'}>{data.issuesCount ? t('needsReview', { count: data.issuesCount }) : t('dataHealthy')}</Badge>
    </div>

    <div className="grid grid-cols-4 gap-4">
      {metrics.map((metric) => {
        const Icon = metric.icon;
        return <Card key={metric.label} className="p-5">
          <div className="flex items-start justify-between">
            <div className="grid size-9 place-items-center rounded-xl bg-white/[.05] text-slate-400"><Icon className="size-[18px]" /></div>
            {metric.badge ? <Badge tone={metric.badgeTone}>{metric.badge}</Badge> : null}
          </div>
          <p className="mt-5 text-xs font-medium text-slate-500">{metric.label}</p>
          <p className={`mt-2 text-2xl font-semibold tracking-tight ${metric.pnl ? pnlClass(data.unrealizedPnlMinor) : 'text-white'}`}>{metric.value}</p>
          <p className="mt-1 text-[11px] text-slate-600">{metric.caption}</p>
        </Card>;
      })}
    </div>

    <div className="grid grid-cols-[1.65fr_1fr] gap-4">
      <Card className="p-5">
        <div className="mb-2 flex items-center justify-between">
          <div><h3 className="font-semibold text-white">{t('valueHistory')}</h3><p className="mt-1 text-xs text-slate-500">{t('deposits')}</p></div>
          <div className="flex gap-2"><Badge tone="violet">{t('totalValue')}</Badge><Badge>{t('deposits')}</Badge></div>
        </div>
        <Chart option={lineOption} height={285} />
      </Card>
      <Card className="p-5">
        <div><h3 className="font-semibold text-white">{t('allocation')}</h3><p className="mt-1 text-xs text-slate-500">{t('value')}</p></div>
        {data.allocation.length
          ? <><Chart option={pieOption} height={215} />
            <div className="grid grid-cols-2 gap-x-4 gap-y-2">{data.allocation.slice(0, 6).map((item) => <div key={item.name} className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-2 text-slate-500"><i className="size-2 rounded-full" style={{ background: item.color }} />{item.name}</span>
              <span className="font-medium text-slate-300">{money(item.valueMinor)}</span></div>)}</div></>
          : <EmptyState icon={<PieChart />} title={t('noAllocation')} text={t('noAllocationText')} />}
      </Card>
    </div>

    <div className="grid grid-cols-[1.35fr_1fr] gap-4">
      <Card className="overflow-hidden">
        <div className="border-b border-white/[.06] px-5 py-4"><h3 className="font-semibold text-white">{t('topPositions')}</h3></div>
        {holdings.length
          ? <div>{holdings.slice(0, 6).map((holding, index) => {
            const value = holding.currentValueMinor * holding.quantity;
            return <div key={holding.id} className="flex items-center gap-4 border-b border-white/[.045] px-5 py-3.5 last:border-0">
              <span className="w-5 text-xs tabular-nums text-slate-600">{String(index + 1).padStart(2, '0')}</span>
              <div className="grid size-10 place-items-center overflow-hidden rounded-xl bg-white/[.04]">
                {holding.iconUrl ? <img src={holding.iconUrl} className="size-9 object-contain" alt="" /> : <Layers3 className="size-4 text-slate-600" />}
              </div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-200">{holding.displayName}</p>
                <p className="mt-1 text-[11px] text-slate-600">{holding.accountName} · {holding.location}</p></div>
              <div className="text-right"><p className="text-sm font-semibold text-white">{money(value)}</p>
                <p className={pnlClass(value - holding.costBasisMinor)}>
                  {value >= holding.costBasisMinor ? <ArrowUpRight className="ml-auto mt-1 size-3.5" /> : <ArrowDownRight className="ml-auto mt-1 size-3.5" />}</p></div>
            </div>;
          })}</div>
          : <EmptyState icon={<Layers3 />} title={t('noHoldings')} text={t('noHoldingsText')} />}
      </Card>

      <div className="space-y-4">
        {/* Movers used to be the five most valuable holdings with a hardcoded 0% change; this is
            now the real 24h move computed from the stored price history. */}
        <Card className="overflow-hidden">
          <div className="flex items-center justify-between border-b border-white/[.06] px-5 py-4">
            <h3 className="font-semibold text-white">{t('movers')}</h3><Badge>{t('change24h')}</Badge>
          </div>
          {data.movers.length
            ? <div>{data.movers.map((mover) => <div key={mover.name} className="flex items-center gap-3 border-b border-white/[.045] px-5 py-3 last:border-0">
              <div className={`grid size-8 shrink-0 place-items-center rounded-lg ${mover.changePercent >= 0 ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-400/10 text-rose-300'}`}>
                {mover.changePercent >= 0 ? <TrendingUp className="size-4" /> : <TrendingDown className="size-4" />}
              </div>
              <span className="min-w-0 flex-1 truncate text-sm text-slate-300">{mover.name}</span>
              <span className={`text-sm font-semibold tabular-nums ${mover.changePercent >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{signed(mover.changePercent)}</span>
            </div>)}</div>
            : <EmptyState icon={<TrendingUp />} title={t('noData')} text={t('livePortfolio')} />}
        </Card>

        <Card className="overflow-hidden">
          <div className="border-b border-white/[.06] px-5 py-4"><h3 className="font-semibold text-white">{t('activity')}</h3></div>
          {data.activity.length
            ? <div className="px-5">{data.activity.map((event) => <div key={event.id} className="flex gap-3 border-b border-white/[.045] py-4 last:border-0">
              <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-violet-400/10 text-violet-300"><CircleDollarSign className="size-4" /></div>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-slate-300">{event.title}</p>
                <p className="mt-1 text-[11px] text-slate-600">{event.type.replaceAll('_', ' ')} · {formatDate(event.at, language)}</p></div>
              <span className="text-xs font-semibold text-slate-300">{event.valueMinor ? money(event.valueMinor) : '—'}</span>
            </div>)}</div>
            : <EmptyState icon={<AlertTriangle />} title={t('noActivity')} text={t('noActivityText')} />}
        </Card>
      </div>
    </div>
  </div>;
}

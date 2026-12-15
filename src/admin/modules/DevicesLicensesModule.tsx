import { useState } from 'react';
import { KeyRound, Smartphone, Store, RefreshCw } from 'lucide-react';
import { LicensesModule } from './LicensesModule';
import { DevicesModule } from './DevicesModule';
import { ShopsModule } from './ShopsModule';

interface Props {
  onRefresh: () => void;
}

export function DevicesLicensesModule({ onRefresh }: Props) {
  const [tab, setTab] = useState<'licenses' | 'devices' | 'shops'>('licenses');

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <KeyRound size={22} className="text-orange-500" />
            <span>Devices, Licenses &amp; Shops</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Control RSA-2048 signed offline entitlements, active device seats, and registered stall profiles.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {[
            { id: 'licenses', label: 'Licenses', icon: KeyRound },
            { id: 'devices', label: 'Registered Devices', icon: Smartphone },
            { id: 'shops', label: 'Shops', icon: Store },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id as any)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                  tab === item.id
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                <Icon size={13} />
                <span>{item.label}</span>
              </button>
            );
          })}
          <button
            onClick={onRefresh}
            className="p-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-orange-500"
            title="Sync View"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {tab === 'licenses' && <LicensesModule />}
      {tab === 'devices' && <DevicesModule />}
      {tab === 'shops' && <ShopsModule />}
    </div>
  );
}


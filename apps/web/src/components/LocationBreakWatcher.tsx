'use client';

import { useEffect, useState } from 'react';
import { MapPinOff } from 'lucide-react';
import { CurrentUser, apiFetch } from '@/lib/api';

interface LocationStatusResponse {
  status: string;
  autoBreakActive?: boolean;
  reason?: string;
  excessMins?: number;
  salaryDeductionTriggered?: boolean;
}

/**
 * Continuous GPS Location Watcher for checked-in employees.
 * - If Location is turned OFF (or employee leaves office radius), automatically starts a break.
 * - When Location turns back ON inside office radius, ends the break (excess > 8 mins triggers deduction).
 * - Super Admin and server-exempt accounts are skipped automatically by the API.
 */
export function LocationBreakWatcher({ user }: { user: CurrentUser | null }) {
  const [alertText, setAlertText] = useState<string | null>(null);

  useEffect(() => {
    if (!user || !user.employeeId || user.isSuperAdmin) return;
    if (typeof window === 'undefined' || !navigator.geolocation) return;

    const sendStatus = async (payload: {
      locationEnabled: boolean;
      latitude?: number;
      longitude?: number;
    }) => {
      try {
        const res = await apiFetch<LocationStatusResponse>('/attendance/location-status', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (res.status === 'EXEMPT' || res.status === 'NOT_WORKING' || res.status === 'WFH_EXEMPT') {
          setAlertText(null);
          return;
        }
        if (res.autoBreakActive) {
          setAlertText(
            `GPS Location OFF / Outside Office — Auto break started. Turn Location ON inside the office immediately (deduction starts after 8 minutes).`,
          );
        } else if (res.status === 'AUTO_BREAK_ENDED' && res.salaryDeductionTriggered) {
          setAlertText(
            `GPS restored. Auto break exceeded 8 mins by ${res.excessMins}m — added to attendance deficit for salary deduction.`,
          );
        } else {
          setAlertText(null);
        }
      } catch {
        // ignore transient network errors
      }
    };

    const reportCurrent = () => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void sendStatus({
            locationEnabled: true,
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          });
        },
        () => {
          void sendStatus({ locationEnabled: false });
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 },
      );
    };

    reportCurrent();
    const timer = setInterval(reportCurrent, 30_000);
    return () => clearInterval(timer);
  }, [user]);

  if (!alertText) return null;

  return (
    <div className="bg-rose-700 text-white px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 shadow">
      <MapPinOff className="h-4 w-4 shrink-0" />
      <span>{alertText}</span>
    </div>
  );
}

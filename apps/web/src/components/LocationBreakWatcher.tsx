'use client';

import { useEffect, useState } from 'react';
import { MapPinOff } from 'lucide-react';
import { DEFAULT_EXEMPT_EMAILS } from '@gfe/shared';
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
    if (
      !user ||
      !user.employeeId ||
      user.isSuperAdmin ||
      (DEFAULT_EXEMPT_EMAILS as readonly string[]).includes(user.email.trim().toLowerCase())
    )
      return;
    if (typeof window === 'undefined' || !navigator.geolocation) return;

    const sendStatus = async (payload: {
      locationEnabled: boolean;
      latitude?: number;
      longitude?: number;
      accuracy?: number;
    }) => {
      try {
        const res = await apiFetch<LocationStatusResponse>('/attendance/location-status', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        if (
          res.status === 'EXEMPT' ||
          res.status === 'NOT_WORKING' ||
          res.status === 'WFH_EXEMPT' ||
          res.status === 'LUNCH_GPS_EXEMPT' ||
          res.status === 'LOW_ACCURACY_SKIP'
        ) {
          setAlertText(null);
          return;
        }
        const istDay = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })).getDate();
        const isHr = Boolean(user.isSuperAdmin || user.roles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'HR_MANAGER'].includes(r.code)));
        const canSeeGpsDetails = isHr || istDay >= 20;

        if (res.autoBreakActive) {
          setAlertText(
            res.reason
              ? `${res.reason} — Please keep GPS Location ON inside the office.`
              : `Please keep GPS Location ON inside the office.`,
          );
        } else if (res.status === 'AUTO_BREAK_ENDED' && res.salaryDeductionTriggered && canSeeGpsDetails) {
          setAlertText(
            `GPS restored. Disconnected break exceeded allowed time by ${res.excessMins}m.`,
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
            accuracy: Math.round(pos.coords.accuracy || 0),
          });
        },
        (err) => {
          // Only treat PERMISSION_DENIED (1) as Location actually turned OFF.
          // Indoor GPS TIMEOUT (3) or POSITION_UNAVAILABLE (2) should retry low-accuracy instead of falsely starting a break.
          if (err.code === err.PERMISSION_DENIED) {
            void sendStatus({ locationEnabled: false });
          } else {
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                void sendStatus({
                  locationEnabled: true,
                  latitude: pos.coords.latitude,
                  longitude: pos.coords.longitude,
                  accuracy: Math.round(pos.coords.accuracy || 0),
                });
              },
              (err2) => {
                if (err2.code === err2.PERMISSION_DENIED) {
                  void sendStatus({ locationEnabled: false });
                }
              },
              { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 },
            );
          }
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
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

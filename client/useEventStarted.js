import { useEffect, useState } from 'react';

export function useEventStarted(startsAt) {
  const [, refresh] = useState(0);
  const start = Date.parse(startsAt);

  useEffect(() => {
    let timer;
    function checkStart() {
      const remaining = start - Date.now();
      if (remaining > 0) {
        timer = setTimeout(checkStart, Math.min(remaining, 2147483647));
      } else {
        refresh(revision => revision + 1);
      }
    }

    checkStart();
    return () => clearTimeout(timer);
  }, [start]);

  return !(start > Date.now());
}

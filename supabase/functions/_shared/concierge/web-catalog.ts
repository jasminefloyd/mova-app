import { depositAmount, type DepositPolicy } from '../../../../packages/domain/src/deposit.ts';
import type { TurnService } from './turn.ts';

type Location = { id: string; name: string; time_zone: string; payment_collector: 'artist' | 'salon' };
type Service = { id: string; name: string; base_price_minor: number; deposit_type: DepositPolicy['type']; deposit_value: number; location_assignment_mode: string };
type Override = { service_id: string; location_id: string; price_minor_override: number | null };

// Use the public menu's location assignments, price overrides and deposit switch.
export function webCatalog(
  services: Service[], locations: Location[], overrides: Override[], depositsOn: boolean,
): TurnService[] {
  return services.map(service => {
    const policy: DepositPolicy = service.deposit_type === 'fixed' ? { type: 'fixed', amountMinor: service.deposit_value }
      : service.deposit_type === 'percent' ? { type: 'percent', basisPoints: service.deposit_value }
      : { type: 'none' };
    const offers = locations.flatMap(location => {
      const override = overrides.find(row => row.service_id === service.id && row.location_id === location.id);
      if (!override && service.location_assignment_mode === 'selected') return [];
      const price = override?.price_minor_override ?? service.base_price_minor;
      const deposit = depositsOn ? depositAmount(price, policy, location.payment_collector) : 0;
      return [{ locationId: location.id, locationName: location.name, price, deposit }];
    });
    return { id: service.id, name: service.name, price_minor: service.base_price_minor, offers };
  }).filter(service => service.offers.length);
}

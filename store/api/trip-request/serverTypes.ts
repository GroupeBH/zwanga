import type { TripRequest, TripPaymentMode, TripRequestVehicleType, UserGender } from '@/types';

export type ServerTripRequest = {
  driverScheduleConflict?: TripRequest['driverScheduleConflict'];
  responseWindow?: { phase: 'driver' | 'passenger' | 'accepting'; expiresAt: string; serverNow: string };
  targetDriverId?: string | null;
  targetDriverName?: string | null;
  targetDriverPriorityUntil?: string | null;
  targetDriverDeclined?: boolean;
  immediateDispatch?: boolean;
  id: string;
  passenger: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    profilePicture: string | null;
    gender?: UserGender | null;
  };
  departureLocation: string;
  arrivalLocation: string;
  departureReference?: string | null;
  arrivalReference?: string | null;
  departureCoordinates: [number, number] | null;
  arrivalCoordinates: [number, number] | null;
  departureDateMin: string;
  departureDateMax: string;
  numberOfSeats: number;
  vehicleType?: TripRequestVehicleType;
  vehicleTypes?: TripRequestVehicleType[] | null;
  maxPricePerSeat: number | null;
  paymentMode?: TripPaymentMode | null;
  description: string | null;
  status: string;
  selectedDriver: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    profilePicture: string | null;
  } | null;
  selectedVehicle: {
    id: string;
    brand: string;
    model: string;
    color: string;
    licensePlate: string;
    photoUrl: string | null;
  } | null;
  selectedPricePerSeat: number | null;
  selectedDriverRequiresPassengerKyc?: boolean | null;
  selectedAt: string | null;
  tripId: string | null;
  driverPickupOverdueNotifiedAt: string | null;
  driverOffers?: ServerDriverOffer[];
  createdAt: string;
  updatedAt: string;
};

export type ServerDriverOffer = {
  negotiationStage?: 'driver_initial' | 'passenger_counter' | 'driver_final' | null;
  previousOfferId?: string | null;
  existingTripId?: string | null;
  id: string;
  tripRequestId: string;
  driver: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    profilePicture: string | null;
    isPremium?: boolean;
    premiumBadge?: boolean;
  };
  vehicle: {
    id: string;
    brand: string;
    model: string;
    color: string;
    licensePlate: string;
    photoUrl: string | null;
  } | null;
  proposedDepartureDate: string;
  pricePerSeat: number | string;
  availableSeats: number;
  message: string | null;
  departureReference?: string | null;
  departureCoordinates?: [number, number] | null;
  arrivalReference?: string | null;
  arrivalCoordinates?: [number, number] | null;
  requiresPassengerKyc?: boolean | null;
  status: string;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ServerDriverOfferWithTripRequest = {
  negotiationStage?: 'driver_initial' | 'passenger_counter' | 'driver_final' | null;
  previousOfferId?: string | null;
  id: string;
  tripRequestId: string;
  driver: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    profilePicture: string | null;
    isPremium?: boolean;
    premiumBadge?: boolean;
  };
  vehicle: {
    id: string;
    brand: string;
    model: string;
    color: string;
    licensePlate: string;
    photoUrl: string | null;
  } | null;
  proposedDepartureDate: string;
  pricePerSeat: number | string;
  availableSeats: number;
  message: string | null;
  departureReference?: string | null;
  departureCoordinates?: [number, number] | null;
  arrivalReference?: string | null;
  arrivalCoordinates?: [number, number] | null;
  requiresPassengerKyc?: boolean | null;
  status: string;
  acceptedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  tripRequest: {
    id: string;
    vehicleType?: TripRequestVehicleType;
    vehicleTypes?: TripRequestVehicleType[] | null;
    departureLocation: string;
    departureReference?: string | null;
    arrivalLocation: string;
    arrivalReference?: string | null;
    departureDateMin: string;
    departureDateMax: string;
    numberOfSeats: number;
    maxPricePerSeat: number | string | null;
    paymentMode?: TripPaymentMode | null;
    status: string;
    passenger: {
      id: string;
      firstName: string;
      lastName: string;
      phone: string;
      profilePicture: string | null;
    };
  };
};

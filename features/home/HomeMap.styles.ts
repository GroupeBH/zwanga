import { Colors } from '@/constants/styles';
import { HOME_DASHBOARD_COLORS } from '@/features/home/homeDashboardTheme';
import {
  StyleSheet
} from 'react-native';
export const styles = StyleSheet.create({
  mapViewport: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden', backgroundColor: '#EDF0EA' },
  map: {
    ...StyleSheet.absoluteFillObject,
  },
  locationLegend: {
    position: 'absolute', left: 16, bottom: 68, maxWidth: '72%',
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14,
    backgroundColor: Colors.white,
  },
  locationLegendDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: HOME_DASHBOARD_COLORS.positionOrange },
  locationLegendPendingDot: { backgroundColor: Colors.gray[500] },
  locationLegendText: { flexShrink: 1, color: HOME_DASHBOARD_COLORS.ink, fontSize: 12, fontWeight: '600' },
  locationLegendSummary: { flexShrink: 1, color: HOME_DASHBOARD_COLORS.ink, fontSize: 12, fontWeight: '700' },
  userLocationCalloutFrame: { paddingHorizontal: 4, paddingTop: 4, paddingBottom: 4 },
  userLocationCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 18,
    backgroundColor: Colors.white,
    borderWidth: 1,
    borderColor: HOME_DASHBOARD_COLORS.line,
    shadowColor: HOME_DASHBOARD_COLORS.ink,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
  },
  userLocationCalloutIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFF0E8',
  },
  userLocationCalloutTarget: {
    width: 12, height: 12, borderRadius: 6,
    borderWidth: 3, borderColor: Colors.white,
    backgroundColor: HOME_DASHBOARD_COLORS.positionOrange,
  },
  userLocationCalloutContent: { flex: 1, minWidth: 0, gap: 2 },
  userLocationCalloutTitle: {
    color: HOME_DASHBOARD_COLORS.muted,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  userLocationCalloutAddress: {
    color: HOME_DASHBOARD_COLORS.ink,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },
  userLocationCalloutPointer: {
    alignSelf: 'center', width: 12, height: 12, marginTop: -7,
    backgroundColor: Colors.white,
    borderRightWidth: 1, borderBottomWidth: 1, borderColor: HOME_DASHBOARD_COLORS.line,
    transform: [{ rotate: '45deg' }],
  },
});

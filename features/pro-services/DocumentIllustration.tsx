import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { documentPresentation } from './documentPresentation';

/** Local, deliberately schematic illustrations, never scans of official documents. */
export function DocumentIllustration({ code, size = 76 }: { code: string; size?: number }) {
  const { kind, color } = documentPresentation(code);
  const car = <G fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round">
    <Path d="M38 43l5-11h23l6 11M35 44h40v15H35z" /><Path d="M40 60v3m29-3v3" />
    <Circle cx="42" cy="51" r="2" fill={color} /><Circle cx="68" cy="51" r="2" fill={color} />
  </G>;
  return <Svg width={size} height={size * 0.76} viewBox="0 0 112 86" accessible={false}>
    <Rect x="0" y="0" width="112" height="86" rx="16" fill={color} opacity="0.08" />
    <Rect x="20" y="18" width="76" height="56" rx="7" fill={color} opacity="0.13" />
    <Rect x="15" y="12" width="78" height="57" rx="7" fill="#FFF" stroke={color} strokeWidth="1.5" />
    <Path d="M22 22h39" stroke={color} strokeWidth="4" strokeLinecap="round" />
    {kind === 'licence' ? <>
      <Rect x="23" y="31" width="24" height="28" rx="4" fill={color} opacity="0.12" />
      <Circle cx="35" cy="39" r="5" fill={color} /><Path d="M27 55v-4c0-7 16-7 16 0v4" fill={color} />
      <Path d="M55 35h26m-26 10h19m-19 10h24" stroke={color} strokeWidth="3" strokeLinecap="round" opacity="0.55" />
    </> : kind === 'plate' ? <>
      <Rect x="24" y="33" width="59" height="24" rx="4" fill={color} />
      <Path d="M30 40v10m8-10v10m9-10v10m11-10v10m10-10v10m8-10v10" stroke="#FFF" strokeWidth="3" />
    </> : kind === 'insurance' ? <>
      <Path d="M55 29l17 6v11c0 11-17 18-17 18S38 57 38 46V35z" fill={color} opacity="0.14" />
      <Path d="M55 29l17 6v11c0 11-17 18-17 18S38 57 38 46V35zM47 45l6 6 11-13" stroke={color} strokeWidth="2.5" fill="none" strokeLinejoin="round" />
    </> : kind === 'sticker' ? <>
      <Circle cx="55" cy="45" r="17" fill={color} opacity="0.12" /><Circle cx="55" cy="45" r="13" stroke={color} fill="none" strokeWidth="2" />
      <Path d="M48 45l5 5 10-10" stroke={color} strokeWidth="3" fill="none" />
    </> : kind === 'registration' || kind === 'transport' ? car : kind === 'transfer' ? <G fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <Path d="M32 38h43l-7-7m7 7-7 7M77 54H34l7-7m-7 7 7 7" />
    </G> : kind === 'loss' ? <>
      <Circle cx="55" cy="45" r="16" stroke={color} strokeWidth="2" fill="none" />
      <Path d="M55 35v12" stroke={color} strokeWidth="3" strokeLinecap="round" /><Circle cx="55" cy="54" r="2" fill={color} />
    </> : <G stroke={color} strokeWidth="2.5" fill="none" strokeLinecap="round">
      <Path d="M26 35l3 3 6-7m-9 16 3 3 6-7m-9 16 3 3 6-7M43 35h36m-36 12h30m-30 12h34" />
    </G>}
  </Svg>;
}

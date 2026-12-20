import React from 'react';
import { Text, View } from 'react-native';
import { d } from './documentFlow.styles';

/** Where the user stands in a request or contract: step, name and what comes next, read as one sentence. */
export function DocumentFlowProgress({ steps, step, phase }: { steps: string[]; step: number; phase?: string }) {
  const index = Math.min(Math.max(step, 0), steps.length - 1);
  const current = steps[index], next = steps[index + 1];
  const where = `${phase ? `${phase} · ` : ''}Étape ${index + 1} sur ${steps.length}`;
  return <View accessible accessibilityLabel={`${where} : ${current}.${next ? ` Ensuite : ${next}.` : ''}`} style={d.progress}>
    <View style={d.progressHead}>
      <Text style={d.progressStep}>{where} · {current}</Text>
      {!!next && <Text style={d.progressNext}>Ensuite : {next}</Text>}
    </View>
    <View style={d.progressTrack}>
      {steps.map((name, position) => <View key={`${position}:${name}`}
        style={[d.progressSegment, position <= index && d.progressActive]} />)}
    </View>
  </View>;
}

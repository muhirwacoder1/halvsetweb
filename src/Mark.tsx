import React from 'react';
import Svg, { Path, Circle } from 'react-native-svg';

export function Mark({ size = 110, color = '#f4f3ef' }: { size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 120 120" accessibilityElementsHidden aria-hidden>
    <Path d="M29 83C8 56 53 30 84 33C116 36 111 67 85 82C67 93 29 88 32 73C35 58 65 47 89 40M79 36C62 17 87 12 98 17C112 23 98 34 90 38M76 42C91 62 94 91 70 103M56 73Q61 77 66 73" fill="none" stroke={color} strokeWidth="3.7" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}
export type IconName = 'menu' | 'arrow' | 'back' | 'plus' | 'close' | 'settings' | 'chat' | 'trash' | 'check' | 'search';
const paths: Record<Exclude<IconName, 'settings'>, string> = {
  menu: 'M5 8H21M5 15H15', arrow: 'M12 20V4M6 10L12 4L18 10', back: 'M15 5L8 12L15 19',
  plus: 'M12 5V19M5 12H19', close: 'M6 6L18 18M6 18L18 6', chat: 'M20 11A8 8 0 0 1 8 18L3 20L5 15A8 8 0 1 1 20 11',
  trash: 'M4 6H20M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
  check: 'M5 12L10 17L20 7', search: 'M16 16L21 21M18 10A8 8 0 1 1 2 10A8 8 0 0 1 18 10',
};
export function Icon({ name, size = 22, color = '#f4f3ef' }: { name: IconName; size?: number; color?: string }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
    {name === 'settings' ? <><Circle cx="12" cy="12" r="4" fill="none" stroke={color} strokeWidth="1.4"/><Path d="M12 2V5M12 19V22M2 12H5M19 12H22M5 5L7 7M17 17L19 19M5 19L7 17M17 7L19 5" stroke={color} strokeWidth="1.4" strokeLinecap="round"/></> : <Path d={paths[name]} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>}
  </Svg>;
}

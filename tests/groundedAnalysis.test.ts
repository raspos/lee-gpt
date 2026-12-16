import { describe, expect, it } from 'vitest';
import { groundedText } from '../src/engine/groundedAnalysis';

const evidence = [
  {n: 8, date: '2025-06-26', excerpt: '신속한 추경 편성과 속도감 있는 집행이 중요합니다.'},
  {n: 9, date: '2025-06-20', excerpt: '추경 예산으로 소비 쿠폰 13조 원을 쓰게 했으니 앞으로 더 잘 될 것.'},
  {n: 10, date: '2025-07-05', excerpt: '12조 1709억 원 규모의 민생회복지원금은 내수 소비와 지역 경제에 활력을 불어넣을 것으로 기대합니다.'},
  {n: 11, date: '2025-07-21', excerpt: '오늘 1차 지급 신청을 시작했습니다.'},
];
describe('근거 문장과 분석의 경계', () => {
  it('출처를 주어로 쓴 경우 해당 발언일을 보존하고 조사를 맞춘다', () => {
    const text = groundedText('내수 진작이 목적입니다. [9]와 [10]은 금액을 서로 다르게 표현했습니다. [8][9][10]', evidence);
    expect(text).toContain('6월 20일 발언과');
    expect(text).toContain('7월 5일 발언은');
    expect(text).not.toContain('[9]');
    expect(groundedText('[8]과 [9]은 금액을 다르게 제시했습니다.', evidence.slice(0, 2))).toBe('');
    expect(groundedText('[99]와 [10]은 다릅니다.', evidence)).toBe('');
    expect(groundedText('와 은 금액을 달리합니다.', evidence)).toBe('');
  });
  it('지급 계획과 신청 개시가 6월 집행의 증거로 바뀌지 않는다', () => {
    const text = groundedText('소비 지원을 제안했습니다. 6월 발언에는 소비쿠폰 예산을 이미 반영해 쓰도록 했다는 설명도 있어, 단순한 검토가 아니라 추경 집행에 들어간 정책으로 언급됐습니다. 7월 21일에는 신청을 시작했습니다.', evidence);
    expect(text).toBe('소비 지원을 제안했습니다. 7월 21일에는 신청을 시작했습니다.');
    expect(groundedText('6월부터 신청이 시작됐습니다.', evidence)).toBe('');
    expect(groundedText('실제 지급 여부는 확인할 수 없습니다.', evidence)).not.toBe('');
  });
  it('발언 날짜와 근거 수치를 대조하고 같은 문장을 반복하지 않는다', () => {
    const seen = new Set<string>();
    const valid = '7월 5일에는 12조 1,709억 원을 언급했습니다.';
    expect(groundedText(valid, evidence, seen)).toBe(valid);
    expect(groundedText(valid, evidence, seen)).toBe('');
    expect(groundedText('6월 20일에는 12조 1709억 원을 언급했습니다.', evidence)).toBe('');
    expect(groundedText('소비쿠폰에 20조 원을 편성했습니다.', evidence)).toBe('');
  });
});

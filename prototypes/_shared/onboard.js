/* 第三轮（评审 A4「60 秒上手」）：首屏只给一句话目标 + 一个按钮；规则在界面里第一次用到时再出现。
 * 用法：Onboard.start({ goal: '一句话目标', button: '开始', onStart: fn })。不联网、不存任何东西。 */
(function (root) {
  'use strict';
  function start(o) {
    var m = document.createElement('div');
    m.className = 'modal onboard';
    m.innerHTML = '<div class="panel center"><p class="goal1"></p><button class="primary big" id="onboardGo"></button>' +
      '<p class="small dim" style="margin-top:10px">规则不用先看——第一次用到时界面会告诉你。</p></div>';
    m.querySelector('.goal1').textContent = o.goal;
    m.querySelector('button').textContent = o.button || '开始';
    document.body.appendChild(m);
    m.querySelector('button').onclick = function () { m.remove(); if (o.onStart) o.onStart(); };
    return m;
  }
  root.Onboard = { start: start };
})(typeof self !== 'undefined' ? self : this);

# encoding: UTF-8
#
# ArchPlan Bridge — Menu, Toolbar, Live Link timer, and offline fallback.
# Ruby 2.2 compatible (SketchUp Pro 2017–2026).

require 'sketchup.rb'
require File.join(File.dirname(__FILE__), 'client')
require File.join(File.dirname(__FILE__), 'builder')
require File.join(File.dirname(__FILE__), 'selection')

module ArchPlan
  module Bridge
    @live_on       = false
    @timer_id      = nil
    @polling       = false
    @last_seq      = 0
    @hello_sent    = false

    def self.live_on?
      @live_on
    end

    def self.product_name
      ver = defined?(Sketchup) && Sketchup.respond_to?(:version) ? Sketchup.version.to_s : ''
      ver.empty? ? 'SketchUp' : "SketchUp #{ver}"
    end

    def self.send_hello_once
      return if @hello_sent
      Client.send_event(
        'type' => 'hello',
        'product' => product_name,
        'pluginVersion' => EXT_VERSION
      )
      @hello_sent = true
    rescue StandardError
      # ignore
    end

    def self.cmd_connect
      h = Client.health
      @hello_sent = false
      send_hello_once
      msg = "ArchPlan Studio v#{h['version']} 연결됨\n" \
            "포트: 127.0.0.1:#{Client.port}\n" \
            "씬 리비전: ##{h['revision']}\n" \
            "라이브 링크: #{@live_on ? 'ON' : 'OFF'}"
      UI.messagebox(msg)
    rescue StandardError => e
      UI.messagebox(e.message)
    end

    def self.cmd_build(groups, title)
      model = Sketchup.active_model
      unless model
        UI.messagebox('열린 SketchUp 모델이 없습니다.')
        return
      end
      offline = false
      scene = nil
      begin
        scene = Client.scene(groups)
        send_hello_once
      rescue StandardError
        if File.file?(Client.scene_file)
          scene = Client.load_scene_file(Client.scene_file)
          offline = true
        else
          UI.messagebox("#{Client::NOT_RUNNING}\n오프라인 파일도 없습니다: #{Client.native_path(Client.scene_file)}")
          return
        end
      end
      stats = Builder.build(model, scene, groups, true)
      Sketchup.status_text = "ArchPlan #{title}: 매스 #{stats['prisms']}, 선 #{stats['plines']}, 문자 #{stats['texts']}"
      UI.messagebox(
        "ArchPlan #{title} 완료#{offline ? ' (오프라인 scene.json)' : ''}\n" \
        "그룹 #{stats['groups']}개 · 매스 #{stats['prisms']}개 · 선 #{stats['plines']}개 · 문자 #{stats['texts']}개" \
        "#{stats['skipped'] > 0 ? " (건너뜀 #{stats['skipped']})" : ''}"
      )
    rescue StandardError => e
      UI.messagebox("ArchPlan 빌드 오류:\n#{e.message}")
    end

    def self.cmd_load_file
      model = Sketchup.active_model
      return unless model
      default_dir = Client.bridge_dir
      default_file = File.file?(Client.scene_file) ? 'scene.json' : ''
      chosen = UI.openpanel('ArchPlan scene.json 열기', default_dir, default_file)
      return unless chosen && File.file?(chosen)
      scene = Client.load_scene_file(chosen)
      stats = Builder.build(model, scene, nil, true)
      UI.messagebox(
        "오프라인 씬 빌드 완료\n파일: #{Client.native_path(chosen)}\n" \
        "그룹 #{stats['groups']}개 · 매스 #{stats['prisms']}개 · 선 #{stats['plines']}개 · 문자 #{stats['texts']}개"
      )
    rescue StandardError => e
      UI.messagebox("파일 불러오기 오류:\n#{e.message}")
    end

    def self.cmd_send_selection
      model = Sketchup.active_model
      return unless model
      if model.selection.empty?
        UI.messagebox('먼저 보낼 면·선·그룹을 선택하세요.')
        return
      end
      data = Selection.collect(model)
      if data['polylines'].empty?
        UI.messagebox('선택 항목에서 추출할 면/선이 없습니다.')
        return
      end
      Client.send_event('type' => 'selection', 'data' => data)
      Sketchup.status_text = "ArchPlan으로 전송 완료: #{data['note']}"
      UI.messagebox("ArchPlan Studio로 전송 완료\n#{data['note']}")
    rescue StandardError => e
      UI.messagebox("선택 영역 전송 오류:\n#{e.message}")
    end

    def self.cmd_clear
      model = Sketchup.active_model
      return unless model
      ans = UI.messagebox('ArchPlan이 생성한 모든 그룹을 지울까요? (사용자 모델은 유지됩니다)', MB_YESNO)
      return unless ans == IDYES
      n = Builder.clear(model, nil)
      Sketchup.status_text = "ArchPlan 그룹 #{n}개 삭제"
    rescue StandardError => e
      UI.messagebox("지우기 오류:\n#{e.message}")
    end

    def self.toggle_live_link
      if @live_on
        stop_live_link
        Sketchup.status_text = 'ArchPlan 라이브 링크 OFF'
      else
        start_live_link
        Sketchup.status_text = 'ArchPlan 라이브 링크 ON (2초 주기)'
      end
    end

    def self.start_live_link
      @live_on = true
      @hello_sent = false
      UI.stop_timer(@timer_id) if @timer_id
      @timer_id = UI.start_timer(2.0, true) { poll_tick }
      poll_tick
    end

    def self.stop_live_link
      @live_on = false
      if @timer_id
        UI.stop_timer(@timer_id)
        @timer_id = nil
      end
    end

    def self.poll_tick
      return unless @live_on
      return if @polling
      @polling = true
      begin
        send_hello_once
        resp = Client.poll(@last_seq)
        cmds = resp.is_a?(Hash) ? resp['commands'] : nil
        if cmds.is_a?(Array) && !cmds.empty?
          cmds.each { |cmd| execute_command(cmd) }
        end
      rescue StandardError
        # Keep timer alive quietly while ArchPlan is closed
      ensure
        @polling = false
      end
    end

    def self.execute_command(cmd)
      seq = cmd['seq'].to_i
      @last_seq = seq if seq > @last_seq
      action = cmd['action'].to_s
      groups = cmd['groups'].is_a?(Array) ? cmd['groups'] : nil
      clear_flag = cmd.key?('clear') ? !!cmd['clear'] : true
      model = Sketchup.active_model

      if action == 'ping'
        Client.send_event('type' => 'ack', 'seq' => seq, 'ok' => true, 'message' => "pong (#{product_name})")
        return
      end
      unless model
        Client.send_event('type' => 'ack', 'seq' => seq, 'ok' => false, 'message' => 'no active model')
        return
      end
      if action == 'clear'
        n = Builder.clear(model, groups)
        Client.send_event('type' => 'ack', 'seq' => seq, 'ok' => true, 'message' => "cleared #{n} groups")
      else
        scene = Client.scene(groups)
        stats = Builder.build(model, scene, groups, clear_flag)
        msg = "built #{stats['prisms']} prisms, #{stats['plines']} plines, #{stats['texts']} texts"
        Sketchup.status_text = "ArchPlan 라이브 반영: #{msg}"
        Client.send_event('type' => 'ack', 'seq' => seq, 'ok' => true, 'message' => msg)
      end
    rescue StandardError => e
      begin
        Client.send_event('type' => 'ack', 'seq' => seq, 'ok' => false, 'message' => e.message.to_s[0, 200])
      rescue StandardError
        # ignore
      end
    end

    unless file_loaded?(__FILE__)
      menu = UI.menu('Extensions').add_submenu('ArchPlan Bridge')
      tb = UI::Toolbar.new('ArchPlan Bridge')

      add_cmd = proc do |label, tip, in_toolbar, &blk|
        c = UI::Command.new(label, &blk)
        c.tooltip = tip
        c.status_bar_text = tip
        menu.add_item(c)
        tb.add_item(c) if in_toolbar
        c
      end

      add_cmd.call('연결 확인 (Connect)', 'ArchPlan Studio 로컬 브리지 연결 확인', true) { cmd_connect }
      add_cmd.call('전체 빌드 (Build All)', '대지·매스·조닝·스페이스프로그램·평면·스케치 모두 빌드', true) { cmd_build(nil, '전체 빌드') }
      menu.add_separator
      add_cmd.call('대지분석 (Site)', '대지경계·이격선·방위표 빌드', false) { cmd_build(['site'], '대지분석') }
      add_cmd.call('매스스터디 (Mass)', '층별 매스 빌드', true) { cmd_build(['mass'], '매스스터디') }
      add_cmd.call('조닝 (Zoning)', '영역별(Z1~Z5) 볼륨 빌드', false) { cmd_build(['zoning'], '조닝') }
      add_cmd.call('스페이스 프로그램 (Program)', '실별 면적 블록 빌드', false) { cmd_build(['program'], '스페이스 프로그램') }
      add_cmd.call('단선 평면 (Plan)', '단선 평면 경계 빌드', false) { cmd_build(['plan'], '단선 평면') }
      add_cmd.call('스케치 스터디 (Study)', '스케치·사진 벡터 선/매스 빌드', true) { cmd_build(['study'], '스케치 스터디') }
      menu.add_separator

      live_cmd = UI::Command.new('라이브 링크 ON/OFF (Live Link)') { toggle_live_link }
      live_cmd.tooltip = '켜두면 ArchPlan Studio에서 [SketchUp에 보내기] 시 자동 반영'
      live_cmd.set_validation_proc { live_on? ? MF_CHECKED : MF_UNCHECKED }
      menu.add_item(live_cmd)
      tb.add_item(live_cmd)

      add_cmd.call('선택 영역 ArchPlan으로 보내기 (Send Selection)', '선택한 면·선·그룹을 ArchPlan 디자인 스터디로 전송', true) { cmd_send_selection }
      menu.add_separator
      add_cmd.call('파일에서 불러오기 (Load scene.json)', '오프라인 scene.json 파일에서 직접 빌드', false) { cmd_load_file }
      add_cmd.call('모두 지우기 (Clear ArchPlan)', 'ArchPlan이 생성한 그룹만 삭제', false) { cmd_clear }

      tb.restore
      file_loaded(__FILE__)
    end
  end
end

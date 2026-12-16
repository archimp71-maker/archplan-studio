# encoding: UTF-8
#
# ArchPlan Bridge - local HTTP client and port discovery (BRIDGE_PROTOCOL.md §1, §2).
# Pure Ruby (no SketchUp API) so it can be unit-tested outside SketchUp.
# Ruby 2.2 compatible (SketchUp 2017) - do not use newer syntax here.

require 'json'
require 'net/http'
require 'uri'

module ArchPlan
  module Bridge
    module Client
      HOST          = '127.0.0.1'.freeze
      DEFAULT_PORTS = (47800..47809).to_a.freeze
      OPEN_TIMEOUT  = 0.5
      READ_TIMEOUT  = 3
      HOST_ID       = 'sketchup'.freeze

      NOT_RUNNING = "ArchPlan Studio 앱에 연결할 수 없습니다.\n" \
                    "(Cannot reach ArchPlan Studio - is the app running?)".freeze

      class BridgeError < StandardError; end

      # Errors meaning "nothing is listening / connection dropped" -> rediscover port.
      CONNECTION_ERRORS = [SystemCallError, IOError, SocketError].freeze

      @port        = nil
      @last_health = nil

      class << self
        attr_reader :port, :last_health
      end

      # ---------------------------------------------------------------- paths

      def self.utf8(str)
        return '' if str.nil?
        s = str.to_s.dup
        return s if s.encoding == Encoding::UTF_8 && s.valid_encoding?
        begin
          s.encode('UTF-8')
        rescue StandardError
          s.force_encoding('UTF-8')
        end
      end

      # %APPDATA%\ArchPlan\bridge  (ARCHPLAN_BRIDGE_DIR overrides, used by tests)
      def self.bridge_dir
        override = ENV['ARCHPLAN_BRIDGE_DIR']
        return utf8(override) if override && !override.empty?
        appdata = ENV['APPDATA']
        if appdata && !appdata.empty?
          File.join(utf8(appdata), 'ArchPlan', 'bridge')
        else
          home = begin
            File.expand_path('~')
          rescue StandardError
            '.'
          end
          File.join(utf8(home), 'Library', 'Application Support', 'ArchPlan', 'bridge')
        end
      end

      def self.port_file
        File.join(bridge_dir, 'port.txt')
      end

      def self.scene_file
        File.join(bridge_dir, 'scene.json')
      end

      # Windows-style path for display / file dialogs.
      def self.native_path(path)
        p = utf8(path)
        (RUBY_PLATFORM =~ /mswin|mingw|cygwin/) ? p.tr('/', '\\') : p
      end

      def self.read_port_file
        path = port_file
        return nil unless File.file?(path)
        data = File.open(path, 'rb') { |f| f.read }.to_s
        digits = data.scan(/\d+/).first
        return nil unless digits
        n = digits.to_i
        (n > 0 && n < 65536) ? n : nil
      rescue StandardError
        nil
      end

      # ------------------------------------------------------------ discovery

      def self.candidate_ports
        list = []
        list << @port if @port
        pf = read_port_file
        list << pf if pf
        list.concat(DEFAULT_PORTS)
        list.uniq
      end

      def self.reset
        @port = nil
      end

      # Returns the working port or nil. Spec §1: port.txt first, then 47800..47809 /health.
      def self.discover(force = false)
        return @port if @port && !force
        @port = nil
        candidate_ports.each do |p|
          h = health_at(p)
          next unless h
          @port = p
          @last_health = h
          return p
        end
        nil
      end

      def self.health_at(port)
        res = http_request(port, :get, '/health', nil)
        (res.is_a?(Hash) && res['ok']) ? res : nil
      rescue StandardError
        nil
      end

      # ----------------------------------------------------------------- HTTP

      def self.http_request(port, method, path, payload)
        http = Net::HTTP.new(HOST, port, nil) # nil => never use a proxy for loopback
        http.open_timeout = OPEN_TIMEOUT
        http.read_timeout = READ_TIMEOUT
        if method == :post
          req = Net::HTTP::Post.new(path)
          req['Content-Type'] = 'application/json; charset=utf-8'
          req.body = JSON.generate(payload || {})
        else
          req = Net::HTTP::Get.new(path)
        end
        req['Accept'] = 'application/json'
        res = http.start { |h| h.request(req) }
        body = res.body.to_s.dup
        body.force_encoding('UTF-8')
        body = body.sub(/\A\uFEFF/, '')
        code = res.code.to_i
        unless code >= 200 && code < 300
          raise BridgeError, "HTTP #{code} (#{path}) #{body[0, 200]}"
        end
        body.strip.empty? ? {} : JSON.parse(body)
      end

      def self.request(method, path, payload = nil)
        port = discover
        raise BridgeError, NOT_RUNNING unless port
        begin
          http_request(port, method, path, payload)
        rescue *CONNECTION_ERRORS => e
          # App restarted on another port? rediscover once.
          @port = nil
          port2 = discover(true)
          raise BridgeError, "#{NOT_RUNNING}\n(#{e.class})" unless port2
          http_request(port2, method, path, payload)
        end
      rescue JSON::ParserError => e
        raise BridgeError, "잘못된 응답 (Invalid JSON from app): #{e.message[0, 200]}"
      rescue Timeout::Error => e
        @port = nil
        raise BridgeError, "응답 시간 초과 (Timeout): #{e.class}"
      end

      # -------------------------------------------------------------- API

      def self.health
        h = request(:get, '/health')
        @last_health = h
        h
      end

      def self.scene(groups = nil)
        path = '/scene'
        if groups && !groups.empty?
          ids = groups.map { |g| URI.encode_www_form_component(g.to_s) }
          path += '?groups=' + ids.join(',')
        end
        scene = request(:get, path)
        validate_scene!(scene)
        scene
      end

      def self.poll(after)
        request(:get, "/poll?host=#{HOST_ID}&after=#{after.to_i}")
      end

      def self.send_event(evt)
        request(:post, '/event', { 'host' => HOST_ID }.merge(evt))
      end

      # Offline fallback: %APPDATA%\ArchPlan\bridge\scene.json (UTF-8, BOM tolerated)
      def self.load_scene_file(path)
        data = File.open(path, 'rb') { |f| f.read }.to_s
        data.force_encoding('UTF-8')
        data = data.sub(/\A\uFEFF/, '')
        scene = JSON.parse(data)
        validate_scene!(scene)
        scene
      rescue JSON::ParserError => e
        raise BridgeError, "scene.json 형식 오류 (Invalid JSON): #{e.message[0, 200]}"
      end

      def self.validate_scene!(scene)
        unless scene.is_a?(Hash) && scene['groups'].is_a?(Array)
          raise BridgeError, '장면 데이터 형식이 올바르지 않습니다 (Not an archplan.scene/1 document)'
        end
        scene
      end
    end
  end
end

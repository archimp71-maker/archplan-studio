# encoding: UTF-8
#
# ArchPlan Bridge — SketchUp Extension Loader (SketchUp Pro 2017–2026)
# Connects offline to ArchPlan Studio via local loopback (127.0.0.1:47800..47809).

require 'sketchup.rb'
require 'extensions.rb'

module ArchPlan
  module Bridge
    EXT_VERSION = '1.0.0'.freeze
    EXT_DIR     = File.dirname(__FILE__).freeze

    unless file_loaded?(__FILE__)
      ex = SketchupExtension.new('ArchPlan Bridge', File.join(EXT_DIR, 'archplan_bridge', 'main'))
      ex.description = 'ArchPlan Studio 로컬 3D 연동 플러그인 (대지분석·매스·조닝·스페이스프로그램·평면·스케치 스터디, 오프라인 전용)'
      ex.version     = EXT_VERSION
      ex.copyright   = 'ArchPlan Studio'
      ex.creator     = 'ArchPlan Studio'
      Sketchup.register_extension(ex, true)
      file_loaded(__FILE__)
    end
  end
end

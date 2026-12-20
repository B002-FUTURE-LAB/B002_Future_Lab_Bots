// Na base, o laser desliga para economizar; sem saber se o robô está nela, não se acusa defeito.
export const lidarState = (tbStatus, checks) => (checks?.scan === true ? 'ok' : tbStatus?.is_docked === false ? 'bad' : 'off');

/* O que cada parte do sistema faz e o que conferir quando ela falha.
   Cada entrada: nome, o que faz, o que para de funcionar, e os passos para resolver, em ordem. */
export const PARTS = {
  pt: {
    server: ['Servidor do painel', 'Recebe os cliques daqui e conversa com os robôs.', 'Nenhum botão funciona e as leituras congelam.', [
      'Espere 20 segundos: ele pode estar reiniciando.', 'Confira se o PC do laboratório está ligado.', 'No PC, rode START_LAB.sh.']],
    agent: ['Agente do PC', 'Liga e desliga os programas no PC: mapa, navegação, missões e RViz.', 'Os botões Ligar e Desligar da navegação e das missões, e o reinício do TurtleBot.', [
      'No PC, use o ícone do agente na área de trabalho.', 'Ou rode: systemctl --user start future-lab-agent']],
    docker: ['Docker', 'Mantém rodando o servidor, o painel e a ponte do PC.', 'O painel inteiro.', ['No PC, rode START_LAB.sh.', 'Se não subir, reinicie o PC.']],
    front: ['Página do painel', 'Mostra estas telas no navegador.', 'A página não abre ou não atualiza.', ['Recarregue a página.', 'No PC, rode START_LAB.sh.']],
    bridgePc: ['Ponte do PC', 'Recebe no PC os dados que vêm do TurtleBot.', 'Todas as leituras do TurtleBot: bateria, base e posição.', [
      'No PC, rode START_LAB.sh: ele liga a ponte.', 'Veja se a ponte do robô também está funcionando.']],
    screen: ['Monitor do PC', 'Permite abrir as janelas 3D e o RViz.', 'Só as janelas 3D. Os robôs continuam funcionando.', ['Entre na conta do laboratório no PC, com o monitor ligado.']],
    tbNet: ['Rede do TurtleBot', 'Liga o computador do robô ao PC pelo Wi-Fi.', 'Tudo no TurtleBot.', [
      'Veja se o robô está ligado.', 'Ponha o robô na base: a bateria pode ter acabado.', 'Confira se o PC e o robô estão na mesma rede.']],
    bridgeTb: ['Ponte do robô', 'Envia os dados do robô para o PC.', 'Bateria, base, posição e movimento.', [
      'Ponha o robô na base e use Reiniciar o TurtleBot. A ponte é refeita no processo.', 'Espere até 3 minutos.']],
    base: ['Base com rodas', 'Move o robô, mede a bateria e encaixa na dock.', 'Dirigir, entrar e sair da base, navegação e missões. A câmera pode continuar funcionando.', [
      'Ponha o robô na base.', 'Use Reiniciar o TurtleBot e espere até 3 minutos.', 'Se não voltar, desligue e ligue o robô pelo botão dele e repita.', 'Ainda sem leitura: siga o guia docs/guides/restart-the-create3-app.md.']],
    service: ['Programas do robô', 'Controlam a câmera, o sensor a laser e a tela do TurtleBot.', 'Câmera, sensor a laser e navegação.', ['Ponha o robô na base.', 'Use Reiniciar o TurtleBot.']],
    lidar: ['Sensor a laser', 'Enxerga paredes e obstáculos. Desliga sozinho na base.', 'A localização no mapa e o desvio de obstáculos.', [
      'Com o robô fora da base, espere 20 segundos.', 'Veja se nada tampa ou trava o sensor, que precisa girar.', 'Use Reiniciar o TurtleBot.']],
    tbCam: ['Câmera do TurtleBot', 'Mostra o vídeo na tela Dirigir. Pode ficar desligada.', 'Só o vídeo. O robô anda sem ela.', ['Ligue a câmera na tela Dirigir.', 'Se a imagem travar, use Reconectar vídeo.']],
    loc: ['Mapa e localização', 'Calcula onde o robô está no mapa.', 'O robô não sabe onde está e a navegação não liga.', ['Na tela Navegação, faça o passo 1.', 'Se já estava ligado, desligue e ligue de novo.']],
    pose: ['Posição no mapa', 'O ponto de partida que você marca para o robô.', 'A navegação não tem de onde começar.', ['Na tela Navegação, faça o passo 3.', 'Se o laser não coincidir com as paredes, marque de novo.']],
    nav2: ['Navegação', 'Escolhe o caminho e desvia de obstáculos.', 'O robô não vai sozinho a lugar nenhum.', ['Na tela Navegação, faça o passo 4.', 'Se falhar, veja os registros de Navegação, abaixo.']],
    manager: ['Gerenciador de missões', 'Recebe o pedido de missão e conduz cada etapa.', 'Missões e entrega completa.', ['Ligue o gerenciador na tela Missões.', 'Se falhar, veja os registros de Missões, abaixo.']],
    armNet: ['Rede do braço', 'Liga o Jetson, o computador do braço, ao PC.', 'Tudo no braço, inclusive a câmera.', ['Veja se o braço está na tomada e ligado.', 'Confira o cabo ou o Wi-Fi do Jetson.', 'Espere 1 minuto depois de ligar.']],
    armBridge: ['Controle do braço', 'Envia os movimentos, lê as juntas e aciona a bomba.', 'O braço não se move e a bomba não liga.', [
      'Use Reiniciar o braço.', 'Se não voltar, desligue e ligue o braço na tomada.', 'Confira o cabo entre o Jetson e o braço.']],
    armCam: ['Câmera do braço', 'Filma a mesa de coleta.', 'O reconhecimento de latas, a coleta com câmera e a entrega completa.', ['Na tela Operar o braço, use Ligar câmera.', 'Confira o cabo USB da câmera no Jetson.', 'Use Reiniciar o braço.']],
    vision: ['Reconhecimento de latas', 'Encontra a blue can e a red can no vídeo. Liga sozinho nos ciclos com câmera.', 'A coleta com câmera não encontra latas.', [
      'Se não vê a lata, diminua a certeza mínima ao lado do vídeo.', 'Se vê latas que não existem, aumente.', 'Melhore a luz e deixe só a lata na mesa.']],
    positions: ['Posições gravadas', 'Os seis pontos que o braço usa para coletar e entregar.', 'Nenhum ciclo do braço começa.', ['Em Ensinar posições, grave as que faltam.', 'Ou recupere uma cópia em Cópias de segurança.']],
    discovery: ['Busca do braço', 'Ajuda os programas do PC a encontrar o braço.', 'A janela 3D e o planejador do braço.', ['Clique em Reiniciar.', 'Espere 10 segundos.']]
  },
  en: {
    server: ['Panel server', 'Receives the clicks made here and talks to the robots.', 'No button works and readings freeze.', [
      'Wait 20 seconds: it may be restarting.', 'Check that the lab PC is on.', 'On the PC, run START_LAB.sh.']],
    agent: ['PC agent', 'Starts and stops programs on the PC: map, navigation, missions and RViz.', 'The start and stop buttons for navigation and missions, and the TurtleBot restart.', [
      'On the PC, use the agent icon on the desktop.', 'Or run: systemctl --user start future-lab-agent']],
    docker: ['Docker', 'Keeps the server, the panel and the PC bridge running.', 'The whole panel.', ['On the PC, run START_LAB.sh.', 'If it does not start, restart the PC.']],
    front: ['Panel page', 'Shows these screens in the browser.', 'The page does not open or update.', ['Reload the page.', 'On the PC, run START_LAB.sh.']],
    bridgePc: ['PC bridge', 'Receives the TurtleBot data on the PC.', 'All TurtleBot readings: battery, dock and position.', [
      'On the PC, run START_LAB.sh: it starts the bridge.', 'Check that the robot bridge is working too.']],
    screen: ['PC monitor', 'Lets 3D windows and RViz open.', 'Only the 3D windows. The robots keep working.', ['Log in to the lab account on the PC, with the monitor on.']],
    tbNet: ['TurtleBot network', 'Connects the robot computer to the PC over Wi-Fi.', 'Everything on the TurtleBot.', [
      'Check that the robot is on.', 'Put the robot on the dock: the battery may be empty.', 'Check that the PC and the robot are on the same network.']],
    bridgeTb: ['Robot bridge', 'Sends the robot data to the PC.', 'Battery, dock, position and movement.', [
      'Put the robot on the dock and use Restart the TurtleBot. That rebuilds the bridge.', 'Wait up to 3 minutes.']],
    base: ['Wheeled base', 'Moves the robot, measures the battery and docks.', 'Driving, docking, navigation and missions. The camera may keep working.', [
      'Put the robot on the dock.', 'Use Restart the TurtleBot and wait up to 3 minutes.', 'If it does not come back, turn the robot off and on with its button and repeat.', 'Still no reading: follow docs/guides/restart-the-create3-app.md.']],
    service: ['Robot programs', 'Control the TurtleBot camera, laser sensor and display.', 'Camera, laser sensor and navigation.', ['Put the robot on the dock.', 'Use Restart the TurtleBot.']],
    lidar: ['Laser sensor', 'Sees walls and obstacles. Turns itself off on the dock.', 'Finding the robot on the map and avoiding obstacles.', [
      'With the robot off the dock, wait 20 seconds.', 'Check that nothing covers or blocks the sensor, which must spin.', 'Use Restart the TurtleBot.']],
    tbCam: ['TurtleBot camera', 'Shows the video on the Drive screen. It may stay off.', 'Only the video. The robot drives without it.', ['Turn the camera on from the Drive screen.', 'If the image freezes, use Reconnect video.']],
    loc: ['Map and localization', 'Works out where the robot is on the map.', 'The robot does not know where it is and navigation will not start.', ['On the Navigation screen, do step 1.', 'If it was already on, stop it and start it again.']],
    pose: ['Position on the map', 'The starting point you mark for the robot.', 'Navigation has nowhere to start from.', ['On the Navigation screen, do step 3.', 'If the laser does not line up with the walls, mark it again.']],
    nav2: ['Navigation', 'Chooses the path and avoids obstacles.', 'The robot cannot go anywhere by itself.', ['On the Navigation screen, do step 4.', 'If it fails, see the Navigation logs below.']],
    manager: ['Mission manager', 'Takes the mission request and runs each stage.', 'Missions and full delivery.', ['Start the manager on the Missions screen.', 'If it fails, see the Missions logs below.']],
    armNet: ['Arm network', 'Connects the Jetson, the arm computer, to the PC.', 'Everything on the arm, including the camera.', ['Check that the arm is plugged in and on.', 'Check the Jetson cable or Wi-Fi.', 'Wait 1 minute after turning it on.']],
    armBridge: ['Arm control', 'Sends movements, reads the joints and runs the pump.', 'The arm does not move and the pump does not start.', [
      'Use Restart the arm.', 'If it does not come back, unplug the arm and plug it in again.', 'Check the cable between the Jetson and the arm.']],
    armCam: ['Arm camera', 'Films the pickup table.', 'Can recognition, picking with the camera and full delivery.', ['On the Operate the arm screen, use Turn on camera.', 'Check the camera USB cable on the Jetson.', 'Use Restart the arm.']],
    vision: ['Can recognition', 'Finds the blue can and the red can in the video. Starts by itself in cycles with the camera.', 'Picking with the camera finds no cans.', [
      'If it misses the can, lower the minimum certainty next to the video.', 'If it sees cans that are not there, raise it.', 'Improve the light and leave only the can on the table.']],
    positions: ['Recorded positions', 'The six points the arm uses to pick up and deliver.', 'No arm cycle starts.', ['In Teach positions, record the missing ones.', 'Or bring back a copy from Backups.']],
    discovery: ['Arm discovery', 'Helps the PC programs find the arm.', 'The 3D window and the arm planner.', ['Click Restart.', 'Wait 10 seconds.']]
  }
};
